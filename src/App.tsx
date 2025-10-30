import { ChangeEvent, DragEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FFmpeg as FFmpegType } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';
import CropModal from './components/CropModal';
import './styles/app.css';

type ImageItem = {
  id: string;
  originalFile: File;
  originalUrl: string;
  croppedFile?: File;
  croppedUrl?: string;
};

const MAX_IMAGES = 10;
const TOTAL_DURATION_SECONDS = 3;
const MIN_AUDIO_SEGMENT_SECONDS = 0.1;

const createId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

type FFmpegInstance = FFmpegType;

const App = () => {
  const [items, setItems] = useState<ImageItem[]>([]);
  const [activeCropId, setActiveCropId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [isDragActive, setIsDragActive] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioDuration, setAudioDuration] = useState<number | null>(null);
  const [audioTrimStart, setAudioTrimStart] = useState(0);
  const [audioTrimEnd, setAudioTrimEnd] = useState<number | null>(null);
  const [isAudioLoading, setIsAudioLoading] = useState(false);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const ffmpegRef = useRef<FFmpegInstance | null>(null);
  const [isFfmpegLoaded, setIsFfmpegLoaded] = useState(false);
  const audioLoaderRef = useRef<HTMLAudioElement | null>(null);

  const croppedCount = useMemo(() => items.filter((item) => item.croppedFile).length, [items]);

  useEffect(() => {
    return () => {
      items.forEach((item) => {
        URL.revokeObjectURL(item.originalUrl);
        if (item.croppedUrl) {
          URL.revokeObjectURL(item.croppedUrl);
        }
      });
      if (videoUrl) {
        URL.revokeObjectURL(videoUrl);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      if (videoUrl) {
        URL.revokeObjectURL(videoUrl);
      }
    };
  }, [videoUrl]);

  useEffect(() => {
    return () => {
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
      }
    };
  }, [audioUrl]);

  useEffect(() => {
    return () => {
      const loader = audioLoaderRef.current;
      if (loader) {
        loader.src = '';
        loader.onloadedmetadata = null;
        loader.onerror = null;
        audioLoaderRef.current = null;
      }
    };
  }, []);

  const loadFfmpeg = useCallback(async () => {
    if (!ffmpegRef.current) {
      const mod = await import('@ffmpeg/ffmpeg');
      let FFmpegConstructor: (new () => FFmpegInstance) | null = null;

      if (mod && typeof mod === 'object') {
        const namedExport = (mod as { FFmpeg?: unknown }).FFmpeg;
        if (typeof namedExport === 'function') {
          FFmpegConstructor = namedExport as new () => FFmpegInstance;
        }

        if (!FFmpegConstructor && 'default' in mod) {
          const modDefault = (mod as { default?: unknown }).default;
          if (typeof modDefault === 'function') {
            FFmpegConstructor = modDefault as new () => FFmpegInstance;
          } else if (modDefault && typeof modDefault === 'object') {
            const defaultObj = modDefault as Record<string, unknown>;
            const embedded = defaultObj.FFmpeg;
            if (typeof embedded === 'function') {
              FFmpegConstructor = embedded as new () => FFmpegInstance;
            }
          }
        }
      }

      if (!FFmpegConstructor) {
        throw new Error('FFmpeg モジュールの読み込みに失敗しました。');
      }

      ffmpegRef.current = new FFmpegConstructor();
    }
    if (!isFfmpegLoaded) {
      setStatusMessage('FFmpeg を読み込み中…（初回は時間がかかります）');
      // Allow @ffmpeg/ffmpeg to fetch core assets from its CDN to keep the static bundle small.
      await ffmpegRef.current.load();
      setIsFfmpegLoaded(true);
    }
    return ffmpegRef.current;
  }, [isFfmpegLoaded]);

  const processImageFiles = useCallback(
    (input: FileList | File[]) => {
      const availableSlots = MAX_IMAGES - items.length;
      if (availableSlots <= 0) {
        setErrorMessage(`アップロードできる画像は最大 ${MAX_IMAGES} 枚までです。`);
        return;
      }

      const files = Array.from(input).filter((file) => file.type.startsWith('image/'));
      if (!files.length) {
        setErrorMessage('画像ファイルを選択してください。');
        return;
      }

      const trimmedFiles = files.slice(0, availableSlots);
      const newItems = trimmedFiles.map((file) => ({
        id: createId(),
        originalFile: file,
        originalUrl: URL.createObjectURL(file)
      }));

      setItems((prev) => [...prev, ...newItems]);
      setErrorMessage(null);

      if (newItems.length) {
        setActiveCropId(newItems[0].id);
      }
    },
    [items.length]
  );

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const { files } = event.target;
    if (!files) return;

    processImageFiles(files);
    event.target.value = '';
  };

  const handleDragOver = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    if (!event.dataTransfer) return;
    event.dataTransfer.dropEffect = 'copy';
    if (!isDragActive) {
      setIsDragActive(true);
    }
  };

  const handleDragLeave = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    const nextTarget = event.relatedTarget as Node | null;
    if (nextTarget && event.currentTarget.contains(nextTarget)) {
      return;
    }
    if (isDragActive) {
      setIsDragActive(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setIsDragActive(false);
    const { files } = event.dataTransfer || {};
    if (!files || files.length === 0) return;
    processImageFiles(files);
  };

  const handleAudioClear = useCallback(() => {
    setAudioFile(null);
    setAudioDuration(null);
    setAudioTrimStart(0);
    setAudioTrimEnd(null);
    setIsAudioLoading(false);
    setAudioUrl((prev) => {
      if (prev) {
        URL.revokeObjectURL(prev);
      }
      return null;
    });
    const loader = audioLoaderRef.current;
    if (loader) {
      loader.src = '';
      loader.onloadedmetadata = null;
      loader.onerror = null;
      audioLoaderRef.current = null;
    }
  }, []);

  const handleAudioChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('audio/')) {
      setErrorMessage('音声ファイルを選択してください。');
      event.target.value = '';
      return;
    }

    const currentLoader = audioLoaderRef.current;
    if (currentLoader) {
      currentLoader.src = '';
      currentLoader.onloadedmetadata = null;
      currentLoader.onerror = null;
      audioLoaderRef.current = null;
    }

    setAudioUrl((prev) => {
      if (prev) {
        URL.revokeObjectURL(prev);
      }
      return null;
    });
    setAudioFile(null);
    setAudioDuration(null);
    setAudioTrimStart(0);
    setAudioTrimEnd(null);
    setIsAudioLoading(true);
    setErrorMessage(null);

    const objectUrl = URL.createObjectURL(file);
    setAudioFile(file);
    setAudioUrl(objectUrl);

    const loader = new Audio();
    loader.preload = 'metadata';

    loader.onloadedmetadata = () => {
      const duration =
        Number.isFinite(loader.duration) && loader.duration > 0 ? loader.duration : null;
      if (!duration) {
        setErrorMessage('音声の長さを取得できませんでした。別のファイルをお試しください。');
        handleAudioClear();
      } else if (duration < MIN_AUDIO_SEGMENT_SECONDS) {
        setErrorMessage(
          `音声の長さが短すぎます。${MIN_AUDIO_SEGMENT_SECONDS} 秒以上のファイルを選択してください。`
        );
        handleAudioClear();
      } else {
        setAudioDuration(duration);
        setAudioTrimStart(0);
        setAudioTrimEnd(duration);
        setIsAudioLoading(false);
      }
      loader.onloadedmetadata = null;
      loader.onerror = null;
    };

    loader.onerror = () => {
      loader.onloadedmetadata = null;
      loader.onerror = null;
      setErrorMessage('音声ファイルの読み込みに失敗しました。');
      handleAudioClear();
    };

    loader.src = objectUrl;
    loader.load();
    audioLoaderRef.current = loader;

    event.target.value = '';
  };

  const handleTrimStartChange = (value: number) => {
    if (audioTrimEnd === null) return;
    const maxStart = Math.max(0, audioTrimEnd - MIN_AUDIO_SEGMENT_SECONDS);
    const clamped = Math.min(Math.max(0, value), maxStart);
    setAudioTrimStart(clamped);
  };

  const handleTrimEndChange = (value: number) => {
    if (audioDuration === null) return;
    const minEnd = audioTrimStart + MIN_AUDIO_SEGMENT_SECONDS;
    const clamped = Math.min(Math.max(minEnd, value), audioDuration);
    setAudioTrimEnd(clamped);
  };

  const formatSeconds = useCallback((value: number) => {
    if (!Number.isFinite(value)) return '0.00';
    const positive = Math.max(value, 0);
    const minutes = Math.floor(positive / 60);
    const seconds = positive - minutes * 60;
    const secondsText = seconds.toFixed(2);
    return minutes > 0 ? `${minutes}:${secondsText.padStart(5, '0')}` : secondsText;
  }, []);

  const handleRemove = (id: string) => {
    setItems((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) {
        URL.revokeObjectURL(target.originalUrl);
        if (target.croppedUrl) {
          URL.revokeObjectURL(target.croppedUrl);
        }
      }
      return prev.filter((item) => item.id !== id);
    });
    if (activeCropId === id) {
      setActiveCropId(null);
    }
  };

  const handleCropConfirm = (id: string, croppedFile: File, croppedPreviewUrl: string) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;

        if (item.croppedUrl) {
          URL.revokeObjectURL(item.croppedUrl);
        }

        return {
          ...item,
          croppedFile,
          croppedUrl: croppedPreviewUrl
        };
      })
    );
    const nextItem = items.find((item) => item.id !== id && !item.croppedFile);
    setActiveCropId(nextItem ? nextItem.id : null);
    setErrorMessage(null);
  };

  const handleCreateVideo = async () => {
    if (isCreating) return;

    const readyItems = items.filter((item) => item.croppedFile);
    if (!readyItems.length) {
      setErrorMessage('最低 1 枚以上トリミング済みの画像が必要です。');
      return;
    }

    if (audioFile) {
      if (isAudioLoading || audioDuration === null || audioTrimEnd === null) {
        setErrorMessage('音声の読み込みが完了してから動画を作成してください。');
        return;
      }
      if (audioTrimEnd - audioTrimStart < MIN_AUDIO_SEGMENT_SECONDS) {
        setErrorMessage(
          `音声のトリミング範囲は最低 ${MIN_AUDIO_SEGMENT_SECONDS} 秒以上にしてください。`
        );
        return;
      }
    }

    setVideoUrl((prev) => {
      if (prev) {
        URL.revokeObjectURL(prev);
      }
      return null;
    });

    setIsCreating(true);
    setErrorMessage(null);
    setStatusMessage('動画を作成しています…');

    const userProvidedAudio = Boolean(audioFile);
    const audioOutputName = userProvidedAudio ? 'audio-trimmed.m4a' : 'audio-silent.m4a';
    const outputVideoName = 'output.mp4';
    let audioInputName: string | null = null;

    try {
      const ffmpeg = await loadFfmpeg();

      for (const [index] of readyItems.entries()) {
        try {
          await ffmpeg.deleteFile(`frame-${index}.png`);
        } catch {
          /* noop */
        }
      }
      try {
        await ffmpeg.deleteFile('slideshow.ffconcat');
      } catch {
        /* noop */
      }
      try {
        await ffmpeg.deleteFile(outputVideoName);
      } catch {
        /* noop */
      }
      if (userProvidedAudio) {
        try {
          await ffmpeg.deleteFile(audioOutputName);
        } catch {
          /* noop */
        }
      }

      const duration = Number((TOTAL_DURATION_SECONDS / readyItems.length).toFixed(3));
      const lines = ['ffconcat version 1.0'];

      for (const [index, item] of readyItems.entries()) {
        const fileName = `frame-${index}.png`;
        const fileData = await fetchFile(item.croppedFile!);
        await ffmpeg.writeFile(fileName, fileData);
        lines.push(`file ${fileName}`);
        lines.push(`duration ${duration}`);
      }
      lines.push(`file frame-${readyItems.length - 1}.png`);

      await ffmpeg.writeFile('slideshow.ffconcat', new TextEncoder().encode(lines.join('\n')));

      if (userProvidedAudio && audioFile && audioDuration !== null && audioTrimEnd !== null) {
        setStatusMessage('音声を処理しています…');
        const extensionMatch = /\.([a-zA-Z0-9]+)$/.exec(audioFile.name);
        const extension = extensionMatch ? extensionMatch[1].toLowerCase() : 'dat';
        audioInputName = `input-audio.${extension}`;
        try {
          await ffmpeg.deleteFile(audioInputName);
        } catch {
          /* noop */
        }
        const audioData = await fetchFile(audioFile);
        await ffmpeg.writeFile(audioInputName, audioData);

        const effectiveTrimEnd = Math.min(audioTrimEnd, audioDuration);
        const shouldTrim =
          audioTrimStart > 0.001 || Math.abs(effectiveTrimEnd - audioDuration) > 0.001;

        const audioCommand = ['-y'];
        if (shouldTrim) {
          audioCommand.push(
            '-ss',
            audioTrimStart.toFixed(3),
            '-to',
            effectiveTrimEnd.toFixed(3)
          );
        }
        audioCommand.push('-i', audioInputName, '-c:a', 'aac', '-b:a', '192k', audioOutputName);
        await ffmpeg.exec(audioCommand);
      } else {
        setStatusMessage('無音トラックを生成しています…');
        const silentCommand = [
          '-y',
          '-f',
          'lavfi',
          '-i',
          'anullsrc=channel_layout=stereo:sample_rate=48000',
          '-t',
          TOTAL_DURATION_SECONDS.toFixed(3),
          '-c:a',
          'aac',
          '-b:a',
          '192k',
          audioOutputName
        ];
        await ffmpeg.exec(silentCommand);
      }

      setStatusMessage('映像と音声を結合中…');
      const command = [
        '-y',
        '-safe',
        '0',
        '-f',
        'concat',
        '-i',
        'slideshow.ffconcat'
      ];

      command.push('-i', audioOutputName);

      command.push(
        '-vf',
        'scale=720:1310:force_original_aspect_ratio=decrease,pad=720:1310:(ow-iw)/2:(oh-ih)/2',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        'faststart'
      );

      command.push('-map', '0:v:0', '-map', '1:a:0', '-c:a', 'copy', '-shortest');

      command.push(outputVideoName);

      await ffmpeg.exec(command);

      const data = await ffmpeg.readFile(outputVideoName);
      if (!(data instanceof Uint8Array)) {
        throw new Error('動画データの取得に失敗しました。');
      }
      const blob = new Blob([data], { type: 'video/mp4' });

      const objectUrl = URL.createObjectURL(blob);
      setVideoUrl(objectUrl);
      setStatusMessage('作成完了！自動的にダウンロードが開始されます。');

      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = `sora2-slideshow-${Date.now()}.mp4`;
      anchor.click();
      anchor.remove();
    } catch (error) {
      console.error(error);
      setErrorMessage(
        error instanceof Error ? error.message : '動画の作成中に予期せぬエラーが発生しました。'
      );
    } finally {
      const ffmpeg = ffmpegRef.current;
      if (ffmpeg) {
        try {
          await ffmpeg.deleteFile(audioOutputName);
        } catch {
          /* noop */
        }
        if (audioInputName) {
          try {
            await ffmpeg.deleteFile(audioInputName);
          } catch {
            /* noop */
          }
        }
      }
      setIsCreating(false);
      setTimeout(() => setStatusMessage(null), 1200);
    }
  };

  const pendingCropItem = activeCropId ? items.find((item) => item.id === activeCropId) : undefined;
  const trimmedAudioDuration =
    audioTrimEnd !== null ? Math.max(audioTrimEnd - audioTrimStart, 0) : 0;
  const maxTrimStart =
    audioTrimEnd !== null ? Math.max(audioTrimEnd - MIN_AUDIO_SEGMENT_SECONDS, 0) : 0;
  const minTrimEnd = audioTrimStart + MIN_AUDIO_SEGMENT_SECONDS;
  const maxTrimEnd = audioDuration ?? 0;

  return (
    <div className="app">
      <header className="app__header">
        <h1>Sora2 カメオ用ショート動画作成アプリ</h1>
        <p>最大 10 枚の画像を 11:20 でトリミングし、合計 3 秒の MP4 スライドショーを生成します。</p>
        <p>アップロードした画像・音声はブラウザ内だけで処理され、サーバーには送信されません。</p>
      </header>

      <section
        className={`uploader${isDragActive ? ' uploader--dragover' : ''}`}
        onDragEnter={handleDragOver}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div>
          {items.length === 0 ? (
            <p>まずは画像をアップロードしてトリミングしましょう。</p>
          ) : (
            <p>
              現在 {items.length} 枚（トリミング済み {croppedCount} 枚）アップロードされています。最大{' '}
              {MAX_IMAGES} 枚まで追加可能です。
            </p>
          )}
        </div>
        <div className="uploader__actions">
          <label className="button">
            画像を選択
            <input type="file" accept="image/*" multiple hidden onChange={handleFileChange} />
          </label>
        </div>
      </section>

      {errorMessage && <div className="status status--error">{errorMessage}</div>}

      <section className="image-grid">
        {items.map((item) => (
          <article key={item.id} className="image-card">
            <div className="image-card__preview">
              <img src={item.croppedUrl ?? item.originalUrl} alt="アップロード画像プレビュー" />
            </div>
            <div className="image-card__tag">
              {item.croppedFile ? 'トリミング済み' : '要トリミング'}
            </div>
            <div className="image-card__actions">
              <button className="button button--ghost" onClick={() => setActiveCropId(item.id)}>
                {item.croppedFile ? '再トリミング' : 'トリミング'}
              </button>
              <button className="button button--ghost" onClick={() => handleRemove(item.id)}>
                削除
              </button>
            </div>
          </article>
        ))}
      </section>

      <section className="audio-section">
        <h2>音声トラック</h2>
        <p>任意の音声をアップロードして動画に合わせてトリミングできます（任意）。</p>
        <div className="uploader__actions">
          <label className="button">
            音声を選択
            <input type="file" accept="audio/*" hidden onChange={handleAudioChange} />
          </label>
          {audioFile && (
            <button className="button button--ghost" onClick={handleAudioClear}>
              音声を削除
            </button>
          )}
        </div>
        {isAudioLoading && <div className="status">音声を読み込み中です…</div>}
        {audioUrl && audioDuration && audioTrimEnd !== null && !isAudioLoading && (
          <div className="audio-controls">
            <div className="audio-controls__summary">
              <span className="audio-controls__filename">{audioFile?.name}</span>
              <span>
                全長 {formatSeconds(audioDuration)} 秒 / 選択範囲{' '}
                {formatSeconds(trimmedAudioDuration)} 秒
              </span>
            </div>
            <audio controls src={audioUrl} className="audio-controls__player">
              お使いのブラウザは音声の再生に対応していません。
            </audio>
            <div className="trim-controls">
              <div className="trim-controls__row">
                <label htmlFor="trim-start">開始位置</label>
                <input
                  id="trim-start"
                  type="range"
                  min={0}
                  max={maxTrimStart}
                  step={0.05}
                  value={audioTrimStart}
                  onChange={(event) => handleTrimStartChange(Number(event.target.value))}
                />
                <span>{formatSeconds(audioTrimStart)} 秒</span>
              </div>
              <div className="trim-controls__row">
                <label htmlFor="trim-end">終了位置</label>
                <input
                  id="trim-end"
                  type="range"
                  min={minTrimEnd}
                  max={maxTrimEnd}
                  step={0.05}
                  value={audioTrimEnd}
                  onChange={(event) => handleTrimEndChange(Number(event.target.value))}
                />
                <span>{formatSeconds(audioTrimEnd)} 秒</span>
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="video-section">
        <h2>動画作成</h2>
        <p>トリミング済みの画像が最低 1 枚あれば作成できます。合計 3 秒のスライドショーになります。</p>
        <div className="uploader__actions">
          <button className="button" onClick={handleCreateVideo} disabled={!croppedCount || isCreating}>
            {isCreating ? '作成中…' : '動画を作成する'}
          </button>
          <button
            className="button button--ghost"
            onClick={() => {
              if (!videoUrl) return;
              const anchor = document.createElement('a');
              anchor.href = videoUrl;
              anchor.download = `sora2-slideshow-${Date.now()}.mp4`;
              anchor.click();
              anchor.remove();
            }}
            disabled={!videoUrl}
          >
            ダウンロード
          </button>
        </div>
        {statusMessage && <div className="status">{statusMessage}</div>}
        {videoUrl && (
          <video controls width={320} style={{ borderRadius: '12px' }}>
            <source src={videoUrl} type="video/mp4" />
            お使いのブラウザは動画再生に対応していません。
          </video>
        )}
      </section>

      {pendingCropItem && (
        <CropModal
          key={pendingCropItem.id}
          imageUrl={pendingCropItem.originalUrl}
          fileName={pendingCropItem.originalFile.name}
          onCancel={() => setActiveCropId(null)}
          onConfirm={(file, previewUrl) => handleCropConfirm(pendingCropItem.id, file, previewUrl)}
        />
      )}
    </div>
  );
};

export default App;

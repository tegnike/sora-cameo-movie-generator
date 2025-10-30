import { useState, useCallback } from 'react';
import Cropper, { Area } from 'react-easy-crop';
import getCroppedImage from '../utils/cropImage';

type CropModalProps = {
  imageUrl: string;
  fileName: string;
  onCancel: () => void;
  onConfirm: (file: File, previewUrl: string) => void;
};

const ASPECT_RATIO = 11 / 20;

const CropModal = ({ imageUrl, fileName, onCancel, onConfirm }: CropModalProps) => {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const handleCropComplete = useCallback((_area: Area, areaPixels: Area) => {
    setCroppedAreaPixels(areaPixels);
  }, []);

  const handleConfirm = async () => {
    if (!croppedAreaPixels || isSaving) return;

    setIsSaving(true);
    try {
      const blob = await getCroppedImage(imageUrl, croppedAreaPixels);
      const safeName = fileName.replace(/\.[^/.]+$/, '');
      const croppedFile = new File([blob], `${safeName}-cropped.png`, { type: 'image/png' });
      const previewUrl = URL.createObjectURL(croppedFile);
      onConfirm(croppedFile, previewUrl);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <header className="modal__header">
          <h2>トリミング</h2>
          <button className="icon-button" onClick={onCancel} aria-label="閉じる">
            ×
          </button>
        </header>
        <div className="modal__body">
          <div className="cropper-wrapper">
            <Cropper
              image={imageUrl}
              crop={crop}
              zoom={zoom}
              aspect={ASPECT_RATIO}
              onCropChange={setCrop}
              onZoomChange={setZoom}
              onCropComplete={handleCropComplete}
              objectFit="contain"
              zoomWithScroll
              showGrid
            />
          </div>
          <label className="slider-label">
            ズーム
            <input
              type="range"
              min={1}
              max={3}
              step={0.01}
              value={zoom}
              onChange={(event) => setZoom(Number(event.target.value))}
            />
          </label>
        </div>
        <footer className="modal__footer">
          <button className="button button--ghost" onClick={onCancel}>
            キャンセル
          </button>
          <button className="button" onClick={handleConfirm} disabled={!croppedAreaPixels || isSaving}>
            {isSaving ? '保存中…' : '決定'}
          </button>
        </footer>
      </div>
    </div>
  );
};

export default CropModal;

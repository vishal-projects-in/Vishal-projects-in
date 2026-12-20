import { Camera, Check, Sparkles, User, X } from 'lucide-react';
import React, { useRef, useState } from 'react';
import { VISHAL_WAVE_CUSTOM_LOGO } from './SplashScreen';

interface GuestLoginModalProps {
  open: boolean;
  initialName: string;
  initialAvatar: string | null;
  canDismiss?: boolean;
  onComplete: (name: string, avatarDataUrl: string | null) => void;
  onClose?: () => void;
}

/**
 * Resize an uploaded image file to a lightweight 180x180 JPEG data URL
 * so it saves cleanly in localStorage with zero lag.
 */
async function compressAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const size = 180;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export const GuestLoginModal: React.FC<GuestLoginModalProps> = ({
  open,
  initialName,
  initialAvatar,
  canDismiss = false,
  onComplete,
  onClose,
}) => {
  const [name, setName] = useState(initialName === 'Vishal' ? '' : initialName);
  const [avatar, setAvatar] = useState<string | null>(initialAvatar);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setUploadError('Please select a JPG, PNG, or WebP photo.');
      return;
    }
    setUploadError(null);
    try {
      const compressed = await compressAvatarFile(file);
      setAvatar(compressed);
    } catch {
      setUploadError('Could not load that image. Please try another photo.');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = name.trim() || 'Guest';
    onComplete(cleaned, avatar);
  };

  return (
    <div
      className="fixed inset-0 z-[105] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Guest Profile Login"
    >
      <div className="w-full max-w-md glass-surface-strong rounded-[30px] p-6 space-y-5 relative shadow-2xl">
        {canDismiss && onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile editor"
            className="absolute top-4 right-4 w-9 h-9 rounded-full glass-button flex items-center justify-center text-white/80 hover:text-white"
          >
            <X size={16} />
          </button>
        )}

        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-white p-1.5 shrink-0 shadow-md flex items-center justify-center">
            <img
              src={VISHAL_WAVE_CUSTOM_LOGO}
              alt="Vishal Wave"
              className="w-full h-full object-contain"
            />
          </div>
          <div>
            <h2 className="font-display text-lg font-extrabold text-white">
              Welcome to Vishal Wave
            </h2>
            <p className="text-xs text-white/65">
              Quick Guest Login — add your name &amp; profile photo
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Profile Picture Picker */}
          <div className="flex flex-col items-center gap-2.5">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="relative group w-24 h-24 rounded-full overflow-hidden ring-2 ring-white/40 bg-white/[0.10] flex items-center justify-center shadow-pulse-glow"
              aria-label="Choose profile picture"
            >
              {avatar ? (
                <img src={avatar} alt="Profile preview" className="w-full h-full object-cover" />
              ) : (
                <User size={36} className="text-white/65" />
              )}
              <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center text-white text-[10px] font-semibold gap-0.5">
                <Camera size={16} />
                <span>Photo</span>
              </div>
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="h-8 px-3.5 rounded-full glass-button text-xs font-semibold text-white inline-flex items-center gap-1.5"
              >
                <Camera size={13} />
                {avatar ? 'Change Photo' : 'Add Profile Picture'}
              </button>
              {avatar && (
                <button
                  type="button"
                  onClick={() => setAvatar(null)}
                  className="h-8 px-3 rounded-full bg-white/[0.08] text-xs text-white/70 hover:text-white"
                >
                  Remove
                </button>
              )}
            </div>
            {uploadError && <p className="text-[11px] text-rose-300">{uploadError}</p>}
          </div>

          {/* Guest Display Name */}
          <div className="space-y-1.5">
            <label htmlFor="vw-guest-name" className="text-xs font-semibold text-white/80 block">
              Your Name
            </label>
            <input
              id="vw-guest-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={28}
              placeholder="e.g. Vishal"
              autoFocus
              className="w-full h-12 px-4 rounded-2xl bg-white/[0.09] border border-white/25 text-sm font-medium text-white placeholder:text-white/45 focus:outline-none focus:border-white/60"
            />
            <p className="text-[11px] text-white/55">
              Your top greeting will show as{' '}
              <strong className="text-white">Hi, {name.trim() || 'Guest'}</strong>
            </p>
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="submit"
              className="flex-1 h-12 rounded-full bg-pulse-gradient shadow-pulse-glow text-sm font-bold text-white inline-flex items-center justify-center gap-2"
            >
              <Check size={16} />
              Start Listening
            </button>
            <button
              type="button"
              onClick={() => onComplete(initialName || 'Guest', avatar)}
              className="h-12 px-4 rounded-full glass-button text-xs font-semibold text-white/80 hover:text-white inline-flex items-center gap-1"
            >
              <Sparkles size={13} />
              Skip
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

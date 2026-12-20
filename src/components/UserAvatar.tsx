import React, { useEffect, useState } from 'react';
import { getInitials } from '../utils/userId';

interface UserAvatarProps {
  name: string;
  photoUrl?: string | null;
  sizeClassName?: string;
  fallbackClassName?: string;
  textClassName?: string;
  ringClassName?: string;
  onClick?: (e: React.MouseEvent) => void;
  ariaLabel?: string;
  badge?: React.ReactNode;
}

export const UserAvatar: React.FC<UserAvatarProps> = ({
  name,
  photoUrl,
  sizeClassName = 'w-11 h-11',
  fallbackClassName = 'bg-[#0B1A1F] text-white',
  textClassName = 'text-xs font-bold',
  ringClassName = '',
  onClick,
  ariaLabel,
  badge,
}) => {
  const [imgFailed, setImgFailed] = useState<boolean>(false);

  useEffect(() => {
    setImgFailed(false);
  }, [photoUrl]);

  const showImg = Boolean(photoUrl && !imgFailed);

  const inner = (
    <span
      className={`relative ${sizeClassName} rounded-full flex items-center justify-center shrink-0 overflow-hidden select-none ${
        showImg ? 'bg-[#0B1A1F]' : fallbackClassName
      } ${ringClassName}`}
    >
      {showImg ? (
        <img
          src={photoUrl || undefined}
          alt={name}
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span className={textClassName}>{getInitials(name)}</span>
      )}
    </span>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel ?? `View ${name}'s photo`}
        className="relative shrink-0 cursor-pointer group focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C94626] rounded-full"
      >
        {inner}
        {badge}
      </button>
    );
  }

  return (
    <span className="relative shrink-0 inline-flex">
      {inner}
      {badge}
    </span>
  );
};

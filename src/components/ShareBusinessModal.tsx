import React from 'react';
import type { DirectChatPeer, UserProfile } from '../types/chat';
import { ShareContentModal } from './ShareContentModal';

export interface ShareableLocalPlace {
  id?: string;
  name: string;
  address?: string;
  lat: number;
  lng: number;
  rating?: number;
  ratingCount?: number;
  categoryLabel?: string;
  hours?: string;
  phone?: string;
  description?: string;
}

interface ShareBusinessModalProps {
  place: ShareableLocalPlace | null;
  myProfile: UserProfile;
  heading?: string;
  onClose: () => void;
  onOpenDirectChat?: (peer: DirectChatPeer) => void;
}

export const ShareBusinessModal: React.FC<ShareBusinessModalProps> = ({
  place,
  myProfile,
  heading,
  onClose,
  onOpenDirectChat,
}) => {
  return (
    <ShareContentModal
      item={
        place
          ? {
              kind: 'business',
              ...place,
            }
          : null
      }
      myProfile={myProfile}
      heading={heading}
      onClose={onClose}
      onOpenDirectChat={onOpenDirectChat}
    />
  );
};

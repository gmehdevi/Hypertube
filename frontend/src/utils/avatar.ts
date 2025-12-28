export type AvatarSize = 'small' | 'large';

const FALLBACKS: Record<AvatarSize, string> = {
  small: 'https://placehold.co/80x80?text=User',
  large: 'https://placehold.co/160x160?text=User',
};

export function avatarSrc(
  url: string | null | undefined,
  size: AvatarSize = 'small',
): string {
  return url || FALLBACKS[size];
}


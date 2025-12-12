import { LanguageCode } from './common';

export interface SubtitleTrack {
  id: string;
  lang: LanguageCode;
  label?: string;
  url?: string;
  isDefault?: boolean;
  source?: string;
  codec?: string;
}

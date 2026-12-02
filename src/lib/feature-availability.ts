import type { AppView } from './types';

/** Features verified as usable with the currently deployed Firebase Hosting + Firestore stack. */
export const AVAILABLE_APP_VIEWS: readonly AppView[] = [
  'overview',
  'composer',
  'calendar',
  'account_settings',
];

export const UNAVAILABLE_FEATURE_MESSAGE =
  'ฟีเจอร์นี้ปิดชั่วคราว เนื่องจากบริการ Backend ที่จำเป็นยังไม่พร้อมใช้งาน';

export function isAvailableAppView(view: AppView): boolean {
  return AVAILABLE_APP_VIEWS.includes(view);
}

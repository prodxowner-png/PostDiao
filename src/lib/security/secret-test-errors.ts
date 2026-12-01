export type SecretTestProvider = 'Gemini' | 'OpenAI' | 'LINE Messaging API';

/**
 * Provider and crypto errors can contain echoed credentials.
 * Deliberately ignore the original error and persist only fixed safe messages.
 */
export function formatSecretTestFailure(provider: SecretTestProvider, _error?: unknown): string {
  switch (provider) {
    case 'Gemini':
      return 'เชื่อมต่อ Gemini API ไม่สำเร็จ กรุณาตรวจสอบ Secret และสิทธิ์การใช้งาน';
    case 'OpenAI':
      return 'ทดสอบ OpenAI API ไม่ผ่าน กรุณาตรวจสอบ Secret และสิทธิ์การใช้งาน';
    case 'LINE Messaging API':
      return 'เชื่อมต่อ LINE Messaging API ไม่สำเร็จ กรุณาตรวจสอบ Secret และสิทธิ์การใช้งาน';
    default:
      return 'ทดสอบการเชื่อมต่อ Secret ไม่สำเร็จ กรุณาตรวจสอบการตั้งค่า';
  }
}

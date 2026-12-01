import { GoogleGenAI } from '@google/genai';
import { decryptSecret } from './crypto';
import { getInternalSecretById, recordSecretTestResult, type AdminSystemSecretPublic } from '../admin/store';

export interface SecretConnectionTestOutcome {
  ok: boolean;
  status: 'passed' | 'failed';
  message: string;
  secret: AdminSystemSecretPublic;
}

export type SecretTestProvider = 'Gemini' | 'OpenAI' | 'LINE Messaging API';

/** Provider and crypto errors can contain echoed credentials. Persist only fixed safe messages. */
export function formatSecretTestFailure(provider: SecretTestProvider, _error?: unknown): string {
  switch (provider) {
    case 'Gemini':
      return 'เชื่อมต่อ Gemini API ไม่สำเร็จ กรุณาตรวจสอบ Secret และสิทธิ์การใช้งาน';
    case 'OpenAI':
      return 'ทดสอบ OpenAI API ไม่ผ่าน กรุณาตรวจสอบ Secret และสิทธิ์การใช้งาน';
    case 'LINE Messaging API':
      return 'เชื่อมต่อ LINE Messaging API ไม่สำเร็จ กรุณาตรวจสอบ Secret และสิทธิ์การใช้งาน';
  }
}

/** Executes a real connection or integrity test for a stored secret in system_secrets. */
export async function testSystemSecretConnection(secretId: string, adminEmail: string): Promise<SecretConnectionTestOutcome> {
  const record = getInternalSecretById(secretId);
  if (!record) throw new Error('ไม่พบรายการ Secret ที่ต้องการทดสอบ');

  let plaintext = '';
  if (record.is_configured && record.encrypted_value && record.iv && record.auth_tag) {
    try {
      plaintext = decryptSecret({
        encryptedValue: record.encrypted_value,
        iv: record.iv,
        authTag: record.auth_tag,
      }).trim();
    } catch {
      const msg = 'ถอดรหัส Secret ไม่สำเร็จ กรุณาตรวจสอบ APP_MASTER_ENCRYPTION_KEY และข้อมูลในตู้นิรภัย';
      const updated = recordSecretTestResult({ id: secretId, status: 'failed', message: msg, adminEmail });
      return { ok: false, status: 'failed', message: msg, secret: updated };
    }
  } else if (process.env[record.key_name]?.trim()) {
    plaintext = process.env[record.key_name]!.trim();
  }

  if (!plaintext) {
    const msg = `ยังไม่ได้ตั้งค่า ${record.key_name} ในตู้นิรภัยหรือ .env`;
    const updated = recordSecretTestResult({ id: secretId, status: 'failed', message: msg, adminEmail });
    return { ok: false, status: 'failed', message: msg, secret: updated };
  }

  if (record.key_name === 'GEMINI_API_KEY') {
    try {
      if (plaintext.length < 15) throw new Error('Invalid key format');
      const ai = new GoogleGenAI({ apiKey: plaintext });
      await ai.models.generateContent({
        model: process.env.GEMINI_MODEL?.trim() || 'gemini-3.8-flash',
        contents: 'ตอบคำว่า OK สั้นๆ 1 คำ',
      });
      const msg = 'เชื่อมต่อ Gemini API สำเร็จ';
      const updated = recordSecretTestResult({ id: secretId, status: 'passed', message: msg, adminEmail });
      return { ok: true, status: 'passed', message: msg, secret: updated };
    } catch (err) {
      const msg = formatSecretTestFailure('Gemini', err);
      const updated = recordSecretTestResult({ id: secretId, status: 'failed', message: msg, adminEmail });
      return { ok: false, status: 'failed', message: msg, secret: updated };
    }
  }

  if (record.key_name === 'OPENAI_API_KEY') {
    try {
      const response = await fetch('https://api.openai.com/v1/models', {
        method: 'GET',
        headers: { Authorization: `Bearer ${plaintext}` },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const msg = 'เชื่อมต่อ OpenAI API (/v1/models) สำเร็จ';
      const updated = recordSecretTestResult({ id: secretId, status: 'passed', message: msg, adminEmail });
      return { ok: true, status: 'passed', message: msg, secret: updated };
    } catch (err) {
      const msg = formatSecretTestFailure('OpenAI', err);
      const updated = recordSecretTestResult({ id: secretId, status: 'failed', message: msg, adminEmail });
      return { ok: false, status: 'failed', message: msg, secret: updated };
    }
  }

  if (record.key_name === 'LINE_CHANNEL_ACCESS_TOKEN') {
    try {
      const response = await fetch('https://api.line.me/v2/bot/info', {
        method: 'GET',
        headers: { Authorization: `Bearer ${plaintext}` },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const botInfo = (await response.json().catch(() => ({}))) as { displayName?: string; basicId?: string };
      const msg = `เชื่อมต่อ LINE Messaging API สำเร็จ (${botInfo.displayName || botInfo.basicId || 'Verified Bot'})`;
      const updated = recordSecretTestResult({ id: secretId, status: 'passed', message: msg, adminEmail });
      return { ok: true, status: 'passed', message: msg, secret: updated };
    } catch (err) {
      const msg = formatSecretTestFailure('LINE Messaging API', err);
      const updated = recordSecretTestResult({ id: secretId, status: 'failed', message: msg, adminEmail });
      return { ok: false, status: 'failed', message: msg, secret: updated };
    }
  }

  if (plaintext.length < 4) {
    const msg = `ค่า ${record.key_name} สั้นเกินไป (ต้องมีอย่างน้อย 4 ตัวอักษร)`;
    const updated = recordSecretTestResult({ id: secretId, status: 'failed', message: msg, adminEmail });
    return { ok: false, status: 'failed', message: msg, secret: updated };
  }

  const sourceLabel = record.is_configured ? 'AES-256-GCM Vault' : 'Environment (.env)';
  const msg = `ตรวจสอบการถอดรหัสและรูปแบบของ ${record.key_name} สำเร็จ (${sourceLabel}, ความยาว ${plaintext.length} ตัวอักษร)`;
  const updated = recordSecretTestResult({ id: secretId, status: 'passed', message: msg, adminEmail });
  return { ok: true, status: 'passed', message: msg, secret: updated };
}

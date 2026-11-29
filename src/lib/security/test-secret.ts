import { GoogleGenAI } from '@google/genai';
import { decryptSecret } from './crypto';
import {
  getInternalSecretById,
  recordSecretTestResult,
  type AdminSystemSecretPublic,
} from '../admin/store';

export interface SecretConnectionTestOutcome {
  ok: boolean;
  status: 'passed' | 'failed';
  message: string;
  secret: AdminSystemSecretPublic;
}

/**
 * Executes a real connection or integrity test for a stored secret in `system_secrets`.
 */
export async function testSystemSecretConnection(
  secretId: string,
  adminEmail: string
): Promise<SecretConnectionTestOutcome> {
  const record = getInternalSecretById(secretId);
  if (!record) {
    throw new Error('ไม่พบรายการ Secret ที่ต้องการทดสอบ');
  }

  let plaintext = '';
  if (record.is_configured && record.encrypted_value && record.iv && record.auth_tag) {
    try {
      plaintext = decryptSecret({
        encryptedValue: record.encrypted_value,
        iv: record.iv,
        authTag: record.auth_tag,
      }).trim();
    } catch (err: any) {
      const msg = `ถอดรหัส AES-256-GCM ไม่สำเร็จ: ${err?.message || 'Invalid ciphertext'}`;
      const updated = recordSecretTestResult({
        id: secretId,
        status: 'failed',
        message: msg,
        adminEmail,
      });
      return { ok: false, status: 'failed', message: msg, secret: updated };
    }
  } else if (process.env[record.key_name]?.trim()) {
    plaintext = process.env[record.key_name]!.trim();
  }

  if (!plaintext) {
    const msg = `ยังไม่ได้ตั้งค่า ${record.key_name} ในตู้นิรภัยหรือ .env`;
    const updated = recordSecretTestResult({
      id: secretId,
      status: 'failed',
      message: msg,
      adminEmail,
    });
    return { ok: false, status: 'failed', message: msg, secret: updated };
  }

  // 1. GEMINI_API_KEY live ping
  if (record.key_name === 'GEMINI_API_KEY') {
    try {
      if (plaintext.length < 15) {
        throw new Error('รูปแบบ GEMINI_API_KEY สั้นผิดปกติ (ต้องมีอย่างน้อย 15 ตัวอักษร)');
      }
      const ai = new GoogleGenAI({ apiKey: plaintext });
      const res = await ai.models.generateContent({
        model: process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash',
        contents: 'ตอบคำว่า OK สั้นๆ 1 คำ',
      });
      const reply = (res.text || 'OK').trim().slice(0, 32);
      const msg = `เชื่อมต่อ Gemini API สำเร็จ (ตอบกลับ: "${reply}")`;
      const updated = recordSecretTestResult({
        id: secretId,
        status: 'passed',
        message: msg,
        adminEmail,
      });
      return { ok: true, status: 'passed', message: msg, secret: updated };
    } catch (err: any) {
      const errText = String(err?.message || err || 'Unknown error');
      const msg = `เชื่อมต่อ Gemini API ไม่สำเร็จ: ${errText.slice(0, 140)}`;
      const updated = recordSecretTestResult({
        id: secretId,
        status: 'failed',
        message: msg,
        adminEmail,
      });
      return { ok: false, status: 'failed', message: msg, secret: updated };
    }
  }

  // 2. OPENAI_API_KEY live models check
  if (record.key_name === 'OPENAI_API_KEY') {
    try {
      const response = await fetch('https://api.openai.com/v1/models', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${plaintext}`,
        },
      });
      if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(`HTTP ${response.status} ${body.slice(0, 80)}`);
      }
      const msg = 'เชื่อมต่อ OpenAI API (/v1/models) สำเร็จ';
      const updated = recordSecretTestResult({
        id: secretId,
        status: 'passed',
        message: msg,
        adminEmail,
      });
      return { ok: true, status: 'passed', message: msg, secret: updated };
    } catch (err: any) {
      const msg = `ทดสอบ OpenAI API ไม่ผ่าน: ${String(err?.message || err).slice(0, 140)}`;
      const updated = recordSecretTestResult({
        id: secretId,
        status: 'failed',
        message: msg,
        adminEmail,
      });
      return { ok: false, status: 'failed', message: msg, secret: updated };
    }
  }

  // 3. LINE_CHANNEL_ACCESS_TOKEN live bot info verification
  if (record.key_name === 'LINE_CHANNEL_ACCESS_TOKEN') {
    try {
      const response = await fetch('https://api.line.me/v2/bot/info', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${plaintext}`,
        },
      });
      if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(`HTTP ${response.status} ${body.slice(0, 80)}`);
      }
      const botInfo = (await response.json().catch(() => ({}))) as {
        displayName?: string;
        basicId?: string;
      };
      const msg = `เชื่อมต่อ LINE Messaging API สำเร็จ (${botInfo.displayName || botInfo.basicId || 'Verified Bot'})`;
      const updated = recordSecretTestResult({
        id: secretId,
        status: 'passed',
        message: msg,
        adminEmail,
      });
      return { ok: true, status: 'passed', message: msg, secret: updated };
    } catch (err: any) {
      const msg = `เชื่อมต่อ LINE Messaging API ไม่สำเร็จ: ${String(err?.message || err).slice(0, 140)}`;
      const updated = recordSecretTestResult({
        id: secretId,
        status: 'failed',
        message: msg,
        adminEmail,
      });
      return { ok: false, status: 'failed', message: msg, secret: updated };
    }
  }

  // 4. Generic decryption & format integrity check
  if (plaintext.length < 4) {
    const msg = `ค่า ${record.key_name} สั้นเกินไป (ต้องมีอย่างน้อย 4 ตัวอักษร)`;
    const updated = recordSecretTestResult({
      id: secretId,
      status: 'failed',
      message: msg,
      adminEmail,
    });
    return { ok: false, status: 'failed', message: msg, secret: updated };
  }

  const sourceLabel = record.is_configured ? 'AES-256-GCM Vault' : 'Environment (.env)';
  const msg = `ตรวจสอบการถอดรหัสและรูปแบบของ ${record.key_name} สำเร็จ (${sourceLabel}, ความยาว ${plaintext.length} ตัวอักษร)`;
  const updated = recordSecretTestResult({
    id: secretId,
    status: 'passed',
    message: msg,
    adminEmail,
  });
  return { ok: true, status: 'passed', message: msg, secret: updated };
}

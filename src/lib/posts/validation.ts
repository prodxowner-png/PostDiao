import { z } from 'zod';

export const mediaItemSchema = z.object({
  url: z
    .string()
    .trim()
    .min(1, 'กรุณาระบุ URL ของไฟล์สื่อ')
    .refine(
      (val) =>
        val.startsWith('https://') ||
        val.startsWith('http://') ||
        val.startsWith('/src/assets/') ||
        val.startsWith('/assets/') ||
        val.startsWith('data:image/'),
      'URL ของไฟล์สื่อไม่ถูกต้อง'
    ),
  type: z.enum(['image', 'video']),
  mimeType: z.string().optional(),
});

export const PLATFORM_CHAR_LIMITS = {
  facebook: 10000,
  instagram: 2200,
  line: 5000,
} as const;

export const postTargetInputSchema = z.object({
  socialAccountId: z.string().min(1, 'รหัสบัญชีโซเชียลไม่ถูกต้อง'),
  platform: z.enum(['facebook', 'instagram', 'line']),
  accountName: z.string().min(1),
  platformAccountId: z.string().min(1),
  customCaption: z.string().max(10000, 'แคปชันยาวเกิน 10,000 ตัวอักษร').default(''),
  customMediaUrls: z.array(mediaItemSchema).max(10).optional(),
});

export const createPostRequestSchema = z
  .object({
    baseCaption: z.string().max(10000, 'แคปชันหลักยาวเกิน 10,000 ตัวอักษร').default(''),
    media: z.array(mediaItemSchema).max(10, 'แนบสื่อได้สูงสุด 10 ไฟล์ต่อโพสต์').default([]),
    mode: z.enum(['now', 'schedule', 'draft']).default('now'),
    scheduledAt: z.string().nullable().optional(),
    targets: z.array(postTargetInputSchema).min(1, 'กรุณาเลือกอย่างน้อย 1 ช่องทางโซเชียล'),
  })
  .superRefine((data, ctx) => {
    for (const target of data.targets) {
      const limit = PLATFORM_CHAR_LIMITS[target.platform];
      const effectiveCaption = target.customCaption || data.baseCaption;
      if (effectiveCaption.length > limit) {
        const platName =
          target.platform === 'instagram'
            ? 'Instagram'
            : target.platform === 'line'
              ? 'LINE OA'
              : 'Facebook';
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['targets'],
          message: `ข้อความสำหรับ ${platName} ยาวเกินกำหนด (${limit.toLocaleString()} ตัวอักษร)`,
        });
      }
    }

    const hasInstagram = data.targets.some((t) => t.platform === 'instagram');
    if (data.mode !== 'draft' && hasInstagram) {
      const igTargets = data.targets.filter((t) => t.platform === 'instagram');
      for (const ig of igTargets) {
        const effectiveMedia =
          ig.customMediaUrls && ig.customMediaUrls.length > 0 ? ig.customMediaUrls : data.media;
        if (effectiveMedia.length === 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['media'],
            message: 'Instagram จำเป็นต้องมีรูปภาพหรือวิดีโออย่างน้อย 1 ไฟล์',
          });
          break;
        }
      }
    }

    if (data.mode !== 'draft') {
      const hasAnyCaptionOrMedia =
        data.baseCaption.trim().length > 0 ||
        data.media.length > 0 ||
        data.targets.some((t) => t.customCaption.trim().length > 0);
      if (!hasAnyCaptionOrMedia) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['baseCaption'],
          message: 'กรุณากรอกแคปชันหรือแนบรูปภาพก่อนเผยแพร่โพสต์',
        });
      }
    }

    if (data.mode === 'schedule') {
      if (!data.scheduledAt) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['scheduledAt'],
          message: 'กรุณาระบุวันและเวลาที่ต้องการตั้งเวลาโพสต์',
        });
      } else {
        const scheduledMs = new Date(data.scheduledAt).getTime();
        if (Number.isNaN(scheduledMs) || scheduledMs <= Date.now()) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['scheduledAt'],
            message: 'เวลาตั้งโพสต์ต้องเป็นเวลาในอนาคตเท่านั้น',
          });
        }
      }
    }
  });

export type CreatePostRequest = z.infer<typeof createPostRequestSchema>;

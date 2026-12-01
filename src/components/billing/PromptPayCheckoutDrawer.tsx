import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ImagePlus,
  Loader2,
  QrCode,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { BILLING_PLANS, type PaidPlanCode } from '../../lib/billing/plans';
import { useWorkspace } from '../../context/WorkspaceContext';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

interface PromptPayCheckoutDrawerProps {
  planCode: PaidPlanCode | null;
  onClose: () => void;
  onSuccess?: () => void;
}

interface QrPayloadResponse {
  planCode: PaidPlanCode;
  planName: string;
  amountThb: number;
  promptPayIdMasked: string;
  accountName: string;
  qrPayload: string;
  qrDataUrl: string;
  isDemoPromptPay: boolean;
}

async function compressSlipImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์รูปสลิปได้'));
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      const img = new Image();
      img.onerror = () => reject(new Error('ไฟล์ที่เลือกไม่ใช่รูปภาพที่รองรับ'));
      img.onload = () => {
        const maxDim = 960;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawUrl);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.82);
        resolve(compressed);
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function PromptPayCheckoutDrawer({
  planCode,
  onClose,
  onSuccess,
}: PromptPayCheckoutDrawerProps) {
  const { submitPaymentSlip } = useWorkspace();
  const [qrData, setQrData] = useState<QrPayloadResponse | null>(null);
  const [loadingQr, setLoadingQr] = useState(false);
  const [qrError, setQrError] = useState<string | null>(null);

  const [slipImageUrl, setSlipImageUrl] = useState<string | null>(null);
  const [slipFileName, setSlipFileName] = useState<string>('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedState, setSubmittedState] = useState<{
    autoApproved: boolean;
    verificationNote: string | null;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!planCode) return;
    let cancelled = false;
    setLoadingQr(true);
    setQrError(null);
    setQrData(null);
    setSlipImageUrl(null);
    setSlipFileName('');
    setNote('');
    setSubmitError(null);
    setSubmittedState(null);

    async function fetchQr() {
      try {
        const res = await fetch('/api/billing/promptpay-qr', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ planCode }),
        });
        const data = (await res.json()) as QrPayloadResponse & { error?: string };
        if (!res.ok) {
          throw new Error(data.error ?? 'ไม่สามารถสร้าง PromptPay QR Code ได้');
        }
        if (!cancelled) {
          setQrData(data);
        }
      } catch (err) {
        if (!cancelled) {
          setQrError(err instanceof Error ? err.message : 'โหลด QR Code ไม่สำเร็จ');
        }
      } finally {
        if (!cancelled) {
          setLoadingQr(false);
        }
      }
    }

    void fetchQr();
    return () => {
      cancelled = true;
    };
  }, [planCode]);

  if (!planCode) return null;

  const plan = BILLING_PLANS[planCode];

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setSubmitError('กรุณาเลือกไฟล์รูปภาพสลิป (PNG, JPG หรือ WebP)');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setSubmitError('ไฟล์รูปภาพมีขนาดเกิน 10MB กรุณาเลือกไฟล์ที่เล็กลง');
      return;
    }

    setSubmitError(null);
    try {
      const compressed = await compressSlipImageToDataUrl(file);
      setSlipImageUrl(compressed);
      setSlipFileName(file.name);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'ไม่สามารถอ่านรูปภาพสลิปได้');
    }
  }

  function handleDownloadQr() {
    if (!qrData) return;
    const link = document.createElement('a');
    link.href = qrData.qrDataUrl;
    link.download = `postdiao-promptpay-${qrData.planCode}-${qrData.amountThb}thb.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  async function handleSubmitSlip() {
    if (!planCode) return;
    if (!slipImageUrl) {
      setSubmitError('กรุณาอัปโหลดรูปสลิปการโอนเงินก่อนกดแจ้งชำระเงิน');
      return;
    }

    setSubmitError(null);
    setSubmitting(true);
    try {
      const result = await submitPaymentSlip({
        planCode,
        slipImageUrl,
        note: note.trim(),
      });
      setSubmittedState({
        autoApproved: result.autoApproved,
        verificationNote: result.verificationNote,
      });
      onSuccess?.();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'ไม่สามารถส่งสลิปได้ในขณะนี้');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="promptpay-drawer-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0F172A]/40 backdrop-blur-[3px] p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-md max-h-[92dvh] bg-white rounded-t-2xl sm:rounded-xl border border-[#E7EAF0] shadow-[0_2px_4px_rgba(10,37,64,0.05),0_16px_36px_-6px_rgba(10,37,64,0.18)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#EDF2F7] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2
              id="promptpay-drawer-title"
              className="text-base font-semibold tracking-[-0.01em] text-[#0F172A] truncate"
            >
              ชำระเงินด้วย PromptPay QR
            </h2>
            <p className="text-xs text-[#64748B] truncate">{plan.thaiName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างชำระเงิน"
            className="h-11 w-11 sm:h-9 sm:w-9 -mr-1.5 rounded-lg flex items-center justify-center text-[#64748B] hover:text-[#0F172A] hover:bg-[#EFF1F4] transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/25"
          >
            <X strokeWidth={1.75} className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {submittedState ? (
            <div className="py-6 text-center space-y-4">
              <div className="h-12 w-12 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-[#047857] flex items-center justify-center mx-auto">
                <CheckCircle2 strokeWidth={1.75} className="h-6 w-6" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-semibold text-[#0F172A]">
                  {submittedState.autoApproved
                    ? 'เปิดใช้งานแพ็กเกจเรียบร้อยแล้ว'
                    : 'ได้รับสลิปการโอนเงินแล้ว'}
                </h3>
                <p className="text-sm text-[#334155] leading-relaxed">
                  {submittedState.autoApproved
                    ? `ระบบตรวจสอบสลิปอัตโนมัติสำเร็จ และอัปเกรดเป็น ${plan.thaiName} ให้ร้านของคุณเรียบร้อยแล้ว`
                    : `ส่งหลักฐานการโอน ฿${plan.priceThb.toLocaleString()} สำหรับ ${plan.thaiName} เรียบร้อยแล้ว ทีมงานจะตรวจสอบและเปิดสิทธิ์ให้โดยเร็ว`}
                </p>
                {submittedState.verificationNote && (
                  <p className="text-xs text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-3 py-2">
                    {submittedState.verificationNote}
                  </p>
                )}
              </div>
              <Button type="button" onClick={onClose} className="w-full font-semibold">
                กลับสู่หน้าแพ็กเกจ
              </Button>
            </div>
          ) : (
            <>
              {/* Exact Amount & QR Card */}
              <div className="rounded-xl border border-[#E7EAF0] bg-[#EFF1F4]/80 p-4 space-y-4">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-medium text-[#334155]">ยอดชำระสุทธิ</span>
                  <span className="text-2xl font-semibold text-[#0F172A] font-sans tabular-nums tracking-[-0.02em]">
                    ฿{plan.priceThb.toLocaleString('th-TH', { minimumFractionDigits: 2 })}
                  </span>
                </div>

                {loadingQr ? (
                  <div className="h-56 flex flex-col items-center justify-center gap-2.5 text-[#334155] bg-white rounded-xl border border-[#E7EAF0]">
                    <Loader2 strokeWidth={1.75} className="h-5 w-5 animate-spin text-[#7C3AED]" />
                    <span className="text-xs">กำลังสร้าง PromptPay QR ยอดตรงเป๊ะ...</span>
                  </div>
                ) : qrError ? (
                  <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECDD3] text-xs text-[#BE123C] flex items-start gap-2">
                    <AlertCircle strokeWidth={1.75} className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{qrError}</span>
                  </div>
                ) : qrData ? (
                  <div className="bg-white rounded-xl border border-[#E7EAF0] shadow-[0_1px_2px_rgba(10,37,64,0.04)] p-4 flex flex-col items-center gap-3">
                    <Badge variant="primary" className="text-[11px] py-0.5">
                      <QrCode strokeWidth={1.75} className="h-3.5 w-3.5" />
                      Thai QR Payment · พร้อมเพย์
                    </Badge>

                    <div className="p-2 rounded-lg border border-[#E7EAF0] bg-white">
                      <img
                        src={qrData.qrDataUrl}
                        alt={`PromptPay QR สำหรับ ${plan.thaiName} ยอด ${plan.priceThb} บาท`}
                        className="w-44 h-44 object-contain"
                      />
                    </div>

                    <div className="text-center space-y-0.5">
                      <p className="text-sm font-semibold text-[#0F172A]">{qrData.accountName}</p>
                      <p className="text-xs text-[#64748B] font-sans tabular-nums">
                        พร้อมเพย์ {qrData.promptPayIdMasked}
                      </p>
                    </div>

                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={handleDownloadQr}
                      className="w-full"
                    >
                      <Download strokeWidth={1.75} className="h-4 w-4 text-[#334155]" />
                      บันทึก QR
                    </Button>
                  </div>
                ) : null}
              </div>

              {/* Slip Upload Dropzone */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="billing-slip-upload"
                    className="text-xs font-semibold text-[#0F172A]"
                  >
                    อัปโหลดสลิปการโอนเงิน
                  </label>
                  <span className="text-[11px] text-[#64748B]">PNG / JPG / WebP</span>
                </div>

                <input
                  id="billing-slip-upload"
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleFileChange}
                  className="sr-only"
                />

                {slipImageUrl ? (
                  <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5]/40 p-3 flex items-center gap-3">
                    <img
                      src={slipImageUrl}
                      alt="ตัวอย่างสลิปที่อัปโหลด"
                      className="h-16 w-12 rounded-lg object-cover border border-[#E7EAF0] shrink-0"
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-xs font-semibold text-[#0F172A] truncate">
                        {slipFileName || 'สลิปโอนเงินพร้อมส่ง'}
                      </p>
                      <p className="text-[11px] font-medium text-[#047857]">แนบสลิปเรียบร้อยแล้ว</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSlipImageUrl(null);
                        setSlipFileName('');
                      }}
                      aria-label="ลบรูปสลิป"
                      className="h-10 w-10 rounded-lg flex items-center justify-center text-[#64748B] hover:text-[#BE123C] hover:bg-[#FEF2F2] transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 strokeWidth={1.75} className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full rounded-xl border border-dashed border-[#CBD5E1] hover:border-[#7C3AED] bg-[#EFF1F4]/70 hover:bg-[#7C3AED]/[0.04] px-4 py-6 flex flex-col items-center justify-center gap-2 text-center transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/25"
                  >
                    <div className="h-10 w-10 rounded-lg bg-white border border-[#E7EAF0] shadow-[0_1px_2px_rgba(10,37,64,0.04)] flex items-center justify-center text-[#7C3AED]">
                      <ImagePlus strokeWidth={1.75} className="h-4 w-4" />
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-xs font-semibold text-[#0F172A]">
                        แตะเพื่อเลือกรูปสลิปจากเครื่อง
                      </p>
                      <p className="text-[11px] text-[#64748B]">
                        กรุณาโอนยอดตรงตาม QR เพื่อความรวดเร็วในการอนุมัติ
                      </p>
                    </div>
                  </button>
                )}

                <div className="space-y-1.5 pt-1">
                  <label
                    htmlFor="billing-slip-note"
                    className="block text-xs font-medium text-[#334155]"
                  >
                    หมายเหตุเพิ่มเติม (ไม่บังคับ)
                  </label>
                  <Input
                    id="billing-slip-note"
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    maxLength={200}
                    placeholder="เช่น โอนจาก K PLUS เวลา 14:20 น."
                  />
                </div>
              </div>

              {submitError && (
                <div className="rounded-lg bg-[#FEF2F2] border border-[#FECDD3] px-3.5 py-2.5 text-xs text-[#BE123C] flex items-start gap-2">
                  <AlertCircle strokeWidth={1.75} className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{submitError}</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Sticky Footer */}
        {!submittedState && (
          <div className="px-5 py-4 border-t border-[#EDF2F7] bg-white pb-safe space-y-2.5 shrink-0">
            <Button
              type="button"
              onClick={() => void handleSubmitSlip()}
              disabled={submitting || loadingQr || Boolean(qrError)}
              className="w-full font-semibold"
            >
              {submitting ? (
                <>
                  <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin" />
                  กำลังส่งข้อมูลชำระเงิน...
                </>
              ) : (
                'แจ้งชำระเงิน'
              )}
            </Button>
            <p className="text-[11px] text-[#64748B] text-center flex items-center justify-center gap-1.5">
              <ShieldCheck strokeWidth={1.75} className="h-3.5 w-3.5 text-[#047857]" />
              ระบบตรวจสอบสลิปและปรับแพ็กเกจอย่างปลอดภัย
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

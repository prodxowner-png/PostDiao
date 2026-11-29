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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-md max-h-[92vh] bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200/80 shadow-[0_24px_48px_-12px_rgba(15,23,42,0.22)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2
              id="promptpay-drawer-title"
              className="text-base font-semibold text-slate-900 truncate"
            >
              ชำระเงินด้วย PromptPay QR
            </h2>
            <p className="text-xs text-slate-500 truncate">{plan.thaiName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างชำระเงิน"
            className="h-8 w-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
          >
            <X strokeWidth={1.75} className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {submittedState ? (
            <div className="py-6 text-center space-y-4">
              <div className="h-12 w-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto ring-1 ring-emerald-600/15">
                <CheckCircle2 strokeWidth={1.75} className="h-6 w-6" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-semibold text-slate-900">
                  {submittedState.autoApproved
                    ? 'เปิดใช้งานแพ็กเกจเรียบร้อยแล้ว'
                    : 'ได้รับสลิปการโอนเงินแล้ว'}
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {submittedState.autoApproved
                    ? `ระบบตรวจสอบสลิปอัตโนมัติสำเร็จ และอัปเกรดเป็น ${plan.thaiName} ให้ร้านของคุณเรียบร้อยแล้ว`
                    : `ส่งหลักฐานการโอน ฿${plan.priceThb.toLocaleString()} สำหรับ ${plan.thaiName} เรียบร้อยแล้ว ทีมงานจะตรวจสอบและเปิดสิทธิ์ให้โดยเร็ว`}
                </p>
                {submittedState.verificationNote && (
                  <p className="text-xs text-amber-700 bg-amber-50 rounded-xl px-3 py-2">
                    {submittedState.verificationNote}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-full h-11 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium transition-colors cursor-pointer"
              >
                กลับสู่หน้าแพ็กเกจ
              </button>
            </div>
          ) : (
            <>
              {/* Exact Amount & QR Card */}
              <div className="rounded-2xl border border-slate-200/80 bg-[#F7F8FA] p-4 space-y-4">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500">ยอดชำระสุทธิ</span>
                  <span className="text-2xl font-semibold text-slate-900 font-sans tabular-nums tracking-tight">
                    ฿{plan.priceThb.toLocaleString('th-TH', { minimumFractionDigits: 2 })}
                  </span>
                </div>

                {loadingQr ? (
                  <div className="h-56 flex flex-col items-center justify-center gap-2 text-slate-500 bg-white rounded-xl border border-slate-200/70">
                    <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
                    <span className="text-xs">กำลังสร้าง PromptPay QR ยอดตรงเป๊ะ...</span>
                  </div>
                ) : qrError ? (
                  <div className="p-4 rounded-xl bg-rose-50 border border-rose-200/80 text-xs text-rose-700 flex items-start gap-2">
                    <AlertCircle strokeWidth={1.75} className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{qrError}</span>
                  </div>
                ) : qrData ? (
                  <div className="bg-white rounded-xl border border-slate-200/70 p-4 flex flex-col items-center gap-3">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-[11px] font-medium text-slate-700">
                      <QrCode strokeWidth={1.75} className="h-3.5 w-3.5 text-slate-600" />
                      Thai QR Payment · พร้อมเพย์
                    </div>

                    <img
                      src={qrData.qrDataUrl}
                      alt={`PromptPay QR สำหรับ ${plan.thaiName} ยอด ${plan.priceThb} บาท`}
                      className="w-48 h-48 rounded-lg border border-slate-100 object-contain"
                    />

                    <div className="text-center space-y-0.5">
                      <p className="text-sm font-semibold text-slate-900">{qrData.accountName}</p>
                      <p className="text-xs text-slate-500 font-sans tabular-nums">
                        พร้อมเพย์ {qrData.promptPayIdMasked}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleDownloadQr}
                      className="w-full h-10 rounded-xl border border-slate-200/80 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <Download strokeWidth={1.75} className="h-4 w-4 text-slate-600" />
                      บันทึก QR
                    </button>
                  </div>
                ) : null}
              </div>

              {/* Slip Upload Dropzone */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="billing-slip-upload"
                    className="text-xs font-semibold text-slate-900"
                  >
                    อัปโหลดสลิปการโอนเงิน
                  </label>
                  <span className="text-[11px] text-slate-400">PNG / JPG / WebP</span>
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
                  <div className="rounded-xl border border-slate-200/80 bg-white p-3 flex items-center gap-3">
                    <img
                      src={slipImageUrl}
                      alt="ตัวอย่างสลิปที่อัปโหลด"
                      className="h-16 w-12 rounded-lg object-cover border border-slate-200/70 shrink-0"
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-xs font-medium text-slate-900 truncate">
                        {slipFileName || 'สลิปโอนเงินพร้อมส่ง'}
                      </p>
                      <p className="text-[11px] text-emerald-700">แนบสลิปเรียบร้อยแล้ว</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSlipImageUrl(null);
                        setSlipFileName('');
                      }}
                      aria-label="ลบรูปสลิป"
                      className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 strokeWidth={1.75} className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full rounded-xl border border-dashed border-slate-300 hover:border-slate-400 bg-slate-50/70 hover:bg-slate-50 px-4 py-6 flex flex-col items-center justify-center gap-2 text-center transition-colors cursor-pointer"
                  >
                    <div className="h-9 w-9 rounded-full bg-white border border-slate-200/80 flex items-center justify-center text-slate-600">
                      <ImagePlus strokeWidth={1.75} className="h-4 w-4" />
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-xs font-medium text-slate-800">
                        แตะเพื่อเลือกรูปสลิปจากเครื่อง
                      </p>
                      <p className="text-[11px] text-slate-500">
                        กรุณาโอนยอดตรงตาม QR เพื่อความรวดเร็วในการอนุมัติ
                      </p>
                    </div>
                  </button>
                )}

                <div>
                  <label
                    htmlFor="billing-slip-note"
                    className="block text-xs font-medium text-slate-600 mb-1"
                  >
                    หมายเหตุเพิ่มเติม (ไม่บังคับ)
                  </label>
                  <input
                    id="billing-slip-note"
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    maxLength={200}
                    placeholder="เช่น โอนจาก K PLUS เวลา 14:20 น."
                    className="w-full h-10 px-3 rounded-xl border border-slate-200/80 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                  />
                </div>
              </div>

              {submitError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200/80 px-3.5 py-2.5 text-xs text-rose-700 flex items-start gap-2">
                  <AlertCircle strokeWidth={1.75} className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{submitError}</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Sticky Footer */}
        {!submittedState && (
          <div className="px-5 py-4 border-t border-slate-100 bg-white space-y-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleSubmitSlip()}
              disabled={submitting || loadingQr || Boolean(qrError)}
              className="w-full h-11 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  กำลังส่งข้อมูลชำระเงิน...
                </>
              ) : (
                'แจ้งชำระเงิน'
              )}
            </button>
            <p className="text-[11px] text-slate-400 text-center flex items-center justify-center gap-1">
              <ShieldCheck strokeWidth={1.75} className="h-3.5 w-3.5 text-emerald-600" />
              ระบบตรวจสอบสลิปและปรับแพ็กเกจอย่างปลอดภัย
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

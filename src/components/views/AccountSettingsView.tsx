import { useEffect, useState, type FormEvent } from 'react';
import {
  Bell,
  Building2,
  Check,
  Clock,
  Globe,
  Mail,
  Phone,
  Save,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';

interface ShopPreferencesState {
  shopName: string;
  contactEmail: string;
  contactPhone: string;
  businessCategory: string;
  defaultTone: 'friendly' | 'professional' | 'urgent_promo' | 'storytelling';
  timezone: string;
  notifyBotStopLoss: boolean;
  notifyBotAutoBoost: boolean;
  notifyTokenExpiry: boolean;
  notifyPostFailure: boolean;
}

const STORAGE_KEY_PREFIX = 'postdiao_shop_prefs_';

export function AccountSettingsView() {
  const { workspace, user, isDemoMode, showToast } = useWorkspace();
  const storageKey = `${STORAGE_KEY_PREFIX}${workspace?.id ?? 'default'}`;

  const [prefs, setPrefs] = useState<ShopPreferencesState>(() => ({
    shopName: workspace?.name ?? 'Baan Botanica TH',
    contactEmail: user?.email ?? 'contact@baanbotanica.th',
    contactPhone: user?.phoneNumber ?? '089-456-7890',
    businessCategory: 'ความงามและสกินแคร์ (Beauty & Skincare)',
    defaultTone: 'friendly',
    timezone: 'Asia/Bangkok (GMT+07:00)',
    notifyBotStopLoss: true,
    notifyBotAutoBoost: true,
    notifyTokenExpiry: true,
    notifyPostFailure: true,
  }));
  const [saving, setSaving] = useState(false);
  const [savedRecently, setSavedRecently] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ShopPreferencesState>;
        setPrefs((prev) => ({
          ...prev,
          ...parsed,
          shopName: parsed.shopName || workspace?.name || prev.shopName,
          contactEmail: parsed.contactEmail || user?.email || prev.contactEmail,
          contactPhone: parsed.contactPhone || user?.phoneNumber || prev.contactPhone,
        }));
      } else if (workspace?.name) {
        setPrefs((prev) => ({
          ...prev,
          shopName: workspace.name,
          contactEmail: user?.email || prev.contactEmail,
          contactPhone: user?.phoneNumber || prev.contactPhone,
        }));
      }
    } catch {
      // ignore localStorage read errors
    }
  }, [storageKey, user?.email, user?.phoneNumber, workspace?.name]);

  function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!prefs.shopName.trim()) {
      showToast('error', 'กรุณาระบุชื่อร้านค้าหรือแบรนด์ของคุณ');
      return;
    }
    setSaving(true);
    try {
      localStorage.setItem(storageKey, JSON.stringify(prefs));
      setSavedRecently(true);
      window.setTimeout(() => setSavedRecently(false), 2500);
      showToast('success', 'บันทึกการตั้งค่าบัญชีและร้านค้าเรียบร้อยแล้ว');
    } catch {
      showToast('error', 'ไม่สามารถบันทึกการตั้งค่าได้ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="w-full max-w-full min-w-0 space-y-5 sm:space-y-6 pb-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900">
            ตั้งค่าบัญชีและร้านค้า
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            จัดการข้อมูลโปรไฟล์ร้านค้า ค่าเริ่มต้นของการเขียนแคปชัน และการแจ้งเตือนระบบ
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <UserCheck strokeWidth={1.75} className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>
            {isDemoMode
              ? 'บัญชีพื้นที่ทำงานสาธิต'
              : user?.email ?? user?.phoneNumber ?? 'บัญชีเจ้าของร้าน'}
          </span>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-5">
        {/* 1. Shop Profile Card */}
        <section className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
            <div className="h-8 w-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <Building2 strokeWidth={1.75} className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">ข้อมูลโปรไฟล์ร้านค้า</h2>
              <p className="text-xs text-slate-500">
                ชื่อแบรนด์และช่องทางติดต่อสำหรับแสดงในใบเสร็จและรายงานประจำเดือน
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
            <div className="space-y-1.5">
              <label htmlFor="pref-shop-name" className="block text-xs font-medium text-slate-700">
                ชื่อร้านค้า / แบรนด์
              </label>
              <input
                id="pref-shop-name"
                type="text"
                value={prefs.shopName}
                onChange={(e) => setPrefs((prev) => ({ ...prev, shopName: e.target.value }))}
                placeholder="ระบุชื่อร้านค้าของคุณ"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200/90 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="pref-category" className="block text-xs font-medium text-slate-700">
                หมวดหมู่ธุรกิจ
              </label>
              <input
                id="pref-category"
                type="text"
                value={prefs.businessCategory}
                onChange={(e) =>
                  setPrefs((prev) => ({ ...prev, businessCategory: e.target.value }))
                }
                placeholder="เช่น แฟชั่น, สกินแคร์, คาเฟ่"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200/90 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="pref-email" className="block text-xs font-medium text-slate-700">
                อีเมลติดต่อหลัก
              </label>
              <div className="relative flex items-center">
                <Mail
                  strokeWidth={1.75}
                  className="h-4 w-4 text-slate-400 absolute left-3.5 pointer-events-none"
                />
                <input
                  id="pref-email"
                  type="email"
                  value={prefs.contactEmail}
                  onChange={(e) =>
                    setPrefs((prev) => ({ ...prev, contactEmail: e.target.value }))
                  }
                  className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl border border-slate-200/90 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="pref-phone" className="block text-xs font-medium text-slate-700">
                เบอร์โทรศัพท์ร้านค้า
              </label>
              <div className="relative flex items-center">
                <Phone
                  strokeWidth={1.75}
                  className="h-4 w-4 text-slate-400 absolute left-3.5 pointer-events-none"
                />
                <input
                  id="pref-phone"
                  type="tel"
                  value={prefs.contactPhone}
                  onChange={(e) =>
                    setPrefs((prev) => ({ ...prev, contactPhone: e.target.value }))
                  }
                  className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl border border-slate-200/90 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          </div>
        </section>

        {/* 2. Content & Timezone Preferences */}
        <section className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
            <div className="h-8 w-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <Sparkles strokeWidth={1.75} className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">ค่าเริ่มต้นของร้านค้าและโซนเวลา</h2>
              <p className="text-xs text-slate-500">
                กำหนดโทนภาษาเริ่มต้นของ Gemini AI และเวลามาตรฐานสำหรับตั้งเวลาโพสต์
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
            <div className="space-y-1.5">
              <label htmlFor="pref-default-tone" className="block text-xs font-medium text-slate-700">
                โทนภาษาเริ่มต้นของแบรนด์ (AI Caption)
              </label>
              <select
                id="pref-default-tone"
                value={prefs.defaultTone}
                onChange={(e) =>
                  setPrefs((prev) => ({
                    ...prev,
                    defaultTone: e.target.value as ShopPreferencesState['defaultTone'],
                  }))
                }
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200/90 bg-white text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="friendly">เป็นกันเอง อบอุ่น</option>
                <option value="professional">มืออาชีพ น่าเชื่อถือ</option>
                <option value="urgent_promo">กระตุ้นปิดการขาย</option>
                <option value="storytelling">เล่าเรื่องชวนติดตาม</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="pref-timezone" className="block text-xs font-medium text-slate-700">
                โซนเวลาสำหรับตั้งเวลาโพสต์และบอทโฆษณา
              </label>
              <div className="relative flex items-center">
                <Globe
                  strokeWidth={1.75}
                  className="h-4 w-4 text-slate-400 absolute left-3.5 pointer-events-none"
                />
                <input
                  id="pref-timezone"
                  type="text"
                  readOnly
                  value={prefs.timezone}
                  className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl border border-slate-200/80 bg-slate-50 text-base sm:text-sm text-slate-600"
                />
                <Clock
                  strokeWidth={1.75}
                  className="h-4 w-4 text-slate-400 absolute right-3.5 pointer-events-none"
                />
              </div>
            </div>
          </div>
        </section>

        {/* 3. Notification Preferences */}
        <section className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
            <div className="h-8 w-8 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
              <Bell strokeWidth={1.75} className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">การแจ้งเตือนบัญชีและบอทอัตโนมัติ</h2>
              <p className="text-xs text-slate-500">
                เลือกเหตุการณ์สำคัญที่ต้องการให้แจ้งเตือนบนแถบกระดิ่งด้านบน
              </p>
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {[
              {
                key: 'notifyBotStopLoss' as const,
                title: 'แจ้งเตือนเมื่อบอท Stop-Loss สั่งหยุดแคมเปญอัตโนมัติ',
                desc: 'แจ้งเตือนทันทีเมื่อต้นทุนต่อทักแชทหรือ CPC เกินเกณฑ์ที่กำหนด',
              },
              {
                key: 'notifyBotAutoBoost' as const,
                title: 'แจ้งเตือนเมื่อบอท Auto-Boost ดันโพสต์ขายดีเป็นโฆษณา',
                desc: 'บันทึกและแจ้งเตือนทุกครั้งที่โพสต์ออร์แกนิกผ่านเกณฑ์ยอดมีส่วนร่วม',
              },
              {
                key: 'notifyTokenExpiry' as const,
                title: 'แจ้งเตือนล่วงหน้าเมื่ออายุ Token บัญชีโฆษณาเหลือน้อยกว่า 7 วัน',
                desc: 'ป้องกันแคมเปญหรือคิวโพสต์สะดุดจากสิทธิ์การเข้าถึงหมดอายุ',
              },
              {
                key: 'notifyPostFailure' as const,
                title: 'แจ้งเตือนเมื่อการเผยแพร่โพสต์บางช่องทางล้มเหลว',
                desc: 'แจ้งเตือนพร้อมปุ่มกดลองส่งซ้ำเฉพาะช่องทางที่ล้มเหลว',
              },
            ].map((item) => {
              const checked = prefs[item.key];
              return (
                <div
                  key={item.key}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs sm:text-sm font-medium text-slate-900">{item.title}</p>
                    <p className="text-xs text-slate-500 mt-0.5">{item.desc}</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={checked}
                    onClick={() =>
                      setPrefs((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                      checked ? 'bg-indigo-600' : 'bg-slate-200'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                        checked ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-60"
          >
            {savedRecently ? (
              <>
                <Check strokeWidth={2} className="h-4 w-4 text-emerald-400" />
                บันทึกเรียบร้อยแล้ว
              </>
            ) : (
              <>
                <Save strokeWidth={1.75} className="h-4 w-4" />
                บันทึกการตั้งค่าบัญชีและร้านค้า
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}

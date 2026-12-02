import { CalendarDays, PenSquare } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import type { AppView } from '../../lib/types';
import { Button } from '../ui/button';

interface OverviewViewProps {
  onNavigate: (view: AppView) => void;
}

export function OverviewView({ onNavigate }: OverviewViewProps) {
  const { workspace, socialAccounts } = useWorkspace();
  const hasSampleAccounts = socialAccounts.some((account) => account.isDemo);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5">
      <section className="space-y-2">
        <h1 className="text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-[#0A2540]">
          {workspace?.name ?? 'พื้นที่ทำงาน PostDiao'}
        </h1>
        <p className="text-sm text-[#697386]">
          พื้นที่ทำงานสำหรับสร้างฉบับร่างและจัดเก็บเนื้อหาใน Workspace
        </p>
      </section>

      <div role="status" className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 space-y-2">
        <p className="text-sm font-semibold text-[#78350F]">โหมดใช้งานพื้นฐาน</p>
        <p className="text-xs leading-relaxed text-[#92400E]">
          ขณะนี้สามารถสร้างและบันทึกฉบับร่างลง Workspace รวมถึงดูปฏิทินได้เท่านั้น การเผยแพร่และการตั้งเวลายังไม่พร้อมใช้งาน
        </p>
        {hasSampleAccounts && (
          <p className="text-xs leading-relaxed text-[#92400E]">
            บัญชี Facebook, Instagram และ LINE ที่เห็นในระบบเป็นข้อมูลตัวอย่าง ยังไม่ได้เชื่อมต่อบัญชีจริง
          </p>
        )}
        <p className="text-xs leading-relaxed text-[#92400E]">
          AI, การเชื่อมต่อโซเชียล, การวิเคราะห์โฆษณา, ระบบอัตโนมัติ และการชำระเงินถูกปิดไว้ชั่วคราว
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Button type="button" onClick={() => onNavigate('composer')} className="min-h-11">
          <PenSquare className="h-4 w-4" /> สร้างฉบับร่าง
        </Button>
        <Button type="button" variant="secondary" onClick={() => onNavigate('calendar')} className="min-h-11">
          <CalendarDays className="h-4 w-4" /> ดูปฏิทินและฉบับร่าง
        </Button>
      </div>
    </div>
  );
}

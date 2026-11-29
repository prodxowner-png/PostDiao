import { useMemo, useState, type FormEvent } from 'react';
import {
  Bot,
  Loader2,
  Pencil,
  Play,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import {
  automationRuleInputSchema,
  formatRuleSummaryTh,
  type AutomationRuleInput,
} from '../../lib/ads/rule-schemas';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { Card } from '../ui/card';
import { Input } from '../ui/input';
import type {
  AdPresetKey,
  AutoBoostAction,
  AutoBoostConditions,
  AutomationRuleRecord,
  StopLossConditions,
} from '../../lib/types';

function formatBangkok(iso: string): string {
  if (!iso) return 'ยังไม่เคยทำงาน';
  return new Intl.DateTimeFormat('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

export function RulesView() {
  const {
    rules,
    adAccounts,
    auditLogs,
    createRule,
    updateRule,
    toggleRuleActive,
    deleteRule,
    runAutonomousWorkers,
  } = useWorkspace();

  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editingRuleActive, setEditingRuleActive] = useState(true);
  const [runningWorkers, setRunningWorkers] = useState(false);

  // Rule builder form state
  const [ruleType, setRuleType] = useState<'auto_boost' | 'stop_loss'>('auto_boost');
  const [name, setName] = useState('');
  const [abMetric, setAbMetric] = useState<'likes' | 'comments' | 'total_engagement'>(
    'total_engagement'
  );
  const [abThreshold, setAbThreshold] = useState(80);
  const [abLookback, setAbLookback] = useState(24);
  const [abAdAccountId, setAbAdAccountId] = useState(adAccounts[0]?.id ?? '');
  const [abPreset, setAbPreset] = useState<AdPresetKey>('messages');
  const [abBudget, setAbBudget] = useState(200);
  const [abDays, setAbDays] = useState(3);

  const [slMetric, setSlMetric] = useState<'cost_per_message' | 'cpc' | 'spend'>(
    'cost_per_message'
  );
  const [slOperator, setSlOperator] = useState<'gt' | 'gte'>('gt');
  const [slThreshold, setSlThreshold] = useState(75);
  const [slMinSpend, setSlMinSpend] = useState(150);

  const [builderError, setBuilderError] = useState<string | null>(null);
  const [savingRule, setSavingRule] = useState(false);

  const systemAuditLogs = useMemo(
    () => auditLogs.filter((l) => l.actorType === 'system'),
    [auditLogs]
  );

  const draftRuleInput = useMemo<AutomationRuleInput>(() => {
    const resolvedAdAcc = abAdAccountId || adAccounts[0]?.id || 'ad_acc_primary';
    if (ruleType === 'auto_boost') {
      return {
        name: name.trim() || 'กฎดันโพสต์อัตโนมัติ',
        rule_type: 'auto_boost',
        is_active: true,
        conditions: {
          metric: abMetric,
          operator: 'gte',
          threshold: Math.max(1, abThreshold || 1),
          lookback_hours: Math.min(168, Math.max(1, abLookback || 24)),
        },
        action: {
          ad_account_id: resolvedAdAcc,
          preset_key: abPreset,
          daily_budget: Math.max(50, abBudget || 50),
          duration_days: Math.min(30, Math.max(1, abDays || 1)),
        },
      };
    }

    return {
      name: name.trim() || 'กฎคุมงบ Stop-Loss',
      rule_type: 'stop_loss',
      is_active: true,
      conditions: {
        metric: slMetric,
        operator: slOperator,
        threshold: Math.max(1, slThreshold || 1),
        min_spend: Math.max(100, slMinSpend || 100),
      },
      action: {
        type: 'pause_ad',
      },
    };
  }, [
    abAdAccountId,
    abBudget,
    abDays,
    abLookback,
    abMetric,
    abPreset,
    abThreshold,
    adAccounts,
    name,
    ruleType,
    slMetric,
    slMinSpend,
    slOperator,
    slThreshold,
  ]);

  function openCreateBuilder() {
    setEditingRuleId(null);
    setEditingRuleActive(true);
    setBuilderError(null);
    setRuleType('auto_boost');
    setName('');
    setAbMetric('total_engagement');
    setAbThreshold(80);
    setAbLookback(24);
    setAbAdAccountId(adAccounts[0]?.id ?? '');
    setAbPreset('messages');
    setAbBudget(200);
    setAbDays(3);
    setSlMetric('cost_per_message');
    setSlOperator('gt');
    setSlThreshold(75);
    setSlMinSpend(150);
    setBuilderOpen(true);
  }

  function openEditBuilder(rule: AutomationRuleRecord) {
    setEditingRuleId(rule.id);
    setEditingRuleActive(rule.isActive);
    setBuilderError(null);
    setRuleType(rule.ruleType);
    setName(rule.name);

    if (rule.ruleType === 'auto_boost') {
      const cond = rule.conditions as AutoBoostConditions;
      const act = rule.action as AutoBoostAction;
      setAbMetric(cond.metric);
      setAbThreshold(cond.threshold);
      setAbLookback(cond.lookback_hours);
      setAbAdAccountId(act.ad_account_id || adAccounts[0]?.id || '');
      setAbPreset(act.preset_key);
      setAbBudget(act.daily_budget);
      setAbDays(act.duration_days);
    } else {
      const cond = rule.conditions as StopLossConditions;
      setSlMetric(cond.metric);
      setSlOperator(cond.operator);
      setSlThreshold(cond.threshold);
      setSlMinSpend(cond.min_spend);
    }

    setBuilderOpen(true);
  }

  async function handleSaveRule(e: FormEvent) {
    e.preventDefault();
    setBuilderError(null);

    const rawCandidate: AutomationRuleInput =
      ruleType === 'auto_boost'
        ? {
            name: name.trim(),
            rule_type: 'auto_boost',
            is_active: editingRuleId ? editingRuleActive : true,
            conditions: {
              metric: abMetric,
              operator: 'gte',
              threshold: abThreshold,
              lookback_hours: abLookback,
            },
            action: {
              ad_account_id: abAdAccountId || adAccounts[0]?.id || '',
              preset_key: abPreset,
              daily_budget: abBudget,
              duration_days: abDays,
            },
          }
        : {
            name: name.trim(),
            rule_type: 'stop_loss',
            is_active: editingRuleId ? editingRuleActive : true,
            conditions: {
              metric: slMetric,
              operator: slOperator,
              threshold: slThreshold,
              min_spend: slMinSpend,
            },
            action: { type: 'pause_ad' },
          };

    const parsed = automationRuleInputSchema.safeParse(rawCandidate);
    if (!parsed.success) {
      setBuilderError(parsed.error.issues[0]?.message ?? 'ข้อมูลกฎไม่ถูกต้อง');
      return;
    }

    setSavingRule(true);
    try {
      if (editingRuleId) {
        await updateRule(editingRuleId, parsed.data);
      } else {
        await createRule(parsed.data);
      }
      setBuilderOpen(false);
      setEditingRuleId(null);
      setName('');
    } catch (err) {
      setBuilderError(err instanceof Error ? err.message : 'บันทึกกฎไม่สำเร็จ');
    } finally {
      setSavingRule(false);
    }
  }

  async function handleRunWorkersNow() {
    setRunningWorkers(true);
    try {
      await runAutonomousWorkers();
    } finally {
      setRunningWorkers(false);
    }
  }

  const stripeSelectClass =
    'w-full min-h-[42px] px-3 rounded-lg border border-[#E3E8EE] bg-white text-sm text-[#0A2540] transition-colors hover:border-[#CBD5E1] focus:outline-none focus:border-[#635BFF] focus:ring-3 focus:ring-[#635BFF]/20';

  return (
    <div className="space-y-6">
      {/* Executive Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#0A2540]">
            กฎบอทอัตโนมัติ
          </h1>
          <p className="text-xs sm:text-sm text-[#425466] mt-0.5">
            ดันโพสต์ยอดนิยมและหยุดแอดที่ต้นทุนเกินกำหนดให้อัตโนมัติภายใต้เพดานงบของคุณ
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:flex sm:items-center shrink-0">
          <Button
            type="button"
            variant="outline"
            disabled={runningWorkers}
            onClick={() => void handleRunWorkersNow()}
            className="min-h-[44px] sm:min-h-[40px] whitespace-nowrap"
          >
            {runningWorkers ? (
              <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin" />
            ) : (
              <Play strokeWidth={1.75} className="h-4 w-4 text-[#635BFF]" />
            )}
            รันตรวจสอบบอททันที
          </Button>

          <Button
            type="button"
            variant="default"
            onClick={openCreateBuilder}
            className="min-h-[44px] sm:min-h-[40px] whitespace-nowrap"
          >
            <Plus strokeWidth={1.75} className="h-4 w-4" />
            สร้างกฎใหม่
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Rules List */}
        <section className="lg:col-span-7 space-y-3">
          <h2 className="text-xs font-semibold text-[#697386] font-sans tabular-nums">
            กฎที่ตั้งไว้ ({rules.length})
          </h2>

          {rules.map((rule) => {
            const isAutoBoost = rule.ruleType === 'auto_boost';
            const summaryText = isAutoBoost
              ? formatRuleSummaryTh({
                  name: rule.name,
                  rule_type: 'auto_boost',
                  is_active: rule.isActive,
                  conditions: rule.conditions as AutoBoostConditions,
                  action: rule.action as AutoBoostAction,
                })
              : formatRuleSummaryTh({
                  name: rule.name,
                  rule_type: 'stop_loss',
                  is_active: rule.isActive,
                  conditions: rule.conditions as StopLossConditions,
                  action: { type: 'pause_ad' },
                });

            return (
              <Card key={rule.id} className="p-4 sm:p-5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <Badge variant={isAutoBoost ? 'primary' : 'destructive'}>
                        {isAutoBoost ? (
                          <Sparkles strokeWidth={1.75} className="h-3 w-3" />
                        ) : (
                          <ShieldAlert strokeWidth={1.75} className="h-3 w-3" />
                        )}
                        {isAutoBoost ? 'Auto-Boost · ทุก 30 นาที' : 'Stop-Loss · ทุก 15 นาที'}
                      </Badge>
                      <span className="text-[#697386] font-sans tabular-nums whitespace-nowrap">
                        ล่าสุด: {formatBangkok(rule.lastTriggeredAt)}
                      </span>
                    </div>
                    <h3 className="text-base font-semibold text-[#0A2540]">{rule.name}</h3>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={rule.isActive}
                      aria-label={`${rule.isActive ? 'ปิด' : 'เปิด'}กฎ ${rule.name}`}
                      onClick={() => void toggleRuleActive(rule.id, !rule.isActive)}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center cursor-pointer"
                    >
                      <span
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                          rule.isActive ? 'bg-[#635BFF]' : 'bg-[#CBD5E1]'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                            rule.isActive ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </span>
                    </button>

                    <button
                      type="button"
                      aria-label={`แก้ไขกฎ ${rule.name}`}
                      title="แก้ไข"
                      onClick={() => openEditBuilder(rule)}
                      className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center gap-1 px-2.5 rounded-lg text-xs font-medium text-[#425466] hover:text-[#0A2540] hover:bg-[#EFF1F4] transition-colors cursor-pointer"
                    >
                      <Pencil strokeWidth={1.75} className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">แก้ไข</span>
                    </button>

                    <button
                      type="button"
                      aria-label={`ลบกฎ ${rule.name}`}
                      onClick={() => void deleteRule(rule.id)}
                      className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] flex items-center justify-center rounded-lg text-[#697386] hover:text-[#BE123C] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
                    >
                      <Trash2 strokeWidth={1.75} className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <p className="text-sm text-[#425466] leading-relaxed">{summaryText}</p>
              </Card>
            );
          })}

          {rules.length === 0 && (
            <Card className="p-8 text-center space-y-3">
              <p className="text-sm text-[#425466]">ยังไม่มีกฎบอทอัตโนมัติในร้านนี้</p>
              <Button
                type="button"
                variant="default"
                onClick={openCreateBuilder}
                className="min-h-[44px] sm:min-h-[40px]"
              >
                สร้างกฎแรกของคุณ
              </Button>
            </Card>
          )}
        </section>

        {/* Bot Activity Feed */}
        <section className="lg:col-span-5 stripe-card overflow-hidden">
          <div className="px-5 py-4 border-b border-[#EDF2F7] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#0A2540] flex items-center gap-2">
              <Bot strokeWidth={1.75} className="h-4 w-4 text-[#635BFF]" />
              บันทึกการทำงานของบอท
            </h2>
            <span className="text-xs text-[#697386] font-sans tabular-nums">
              {systemAuditLogs.length} รายการ
            </span>
          </div>

          <div className="divide-y divide-[#EDF2F7] max-h-[540px] overflow-y-auto">
            {systemAuditLogs.map((log) => (
              <div key={log.id} className="px-5 py-3.5 space-y-1">
                <p className="text-xs font-medium text-[#0A2540] leading-relaxed">{log.summary}</p>
                {typeof log.metadata?.postSnippet === 'string' && (
                  <p className="text-[11px] text-[#5248E5] truncate">
                    โพสต์ที่ถูกดัน: {log.metadata.postSnippet}
                  </p>
                )}
                <p className="text-[11px] text-[#697386] font-sans tabular-nums">
                  {formatBangkok(log.createdAt)}
                </p>
              </div>
            ))}

            {systemAuditLogs.length === 0 && (
              <div className="p-6 text-center text-xs text-[#697386]">
                ยังไม่มีกิจกรรมจากบอท กด &ldquo;รันตรวจสอบบอททันที&rdquo; เพื่อทดสอบเงื่อนไข
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Visual Rule Builder Dialog (Create & Edit) */}
      {builderOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="rule-builder-title"
          className="fixed inset-0 z-50 bg-[#0A2540]/45 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
        >
          <form
            onSubmit={handleSaveRule}
            className="max-w-lg w-full bg-white border border-[#E3E8EE] rounded-xl p-5 sm:p-6 space-y-5 stripe-popover my-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="rule-builder-title" className="text-base font-semibold text-[#0A2540]">
                  {editingRuleId ? 'แก้ไขกฎบอทอัตโนมัติ' : 'สร้างกฎบอทอัตโนมัติใหม่'}
                </h3>
                <p className="text-xs text-[#697386] mt-0.5">
                  {editingRuleId
                    ? 'ปรับเงื่อนไขและงบประมาณ แล้วตรวจสอบสรุปภาษาไทยก่อนบันทึก'
                    : 'เลือกประเภทกฎและตรวจสอบสรุปภาษาไทยก่อนบันทึก'}
                </p>
              </div>
              <button
                type="button"
                aria-label="ปิดหน้าต่างตั้งค่ากฎ"
                onClick={() => {
                  setBuilderOpen(false);
                  setEditingRuleId(null);
                }}
                className="h-9 w-9 rounded-lg flex items-center justify-center text-[#697386] hover:text-[#0A2540] hover:bg-[#EFF1F4] transition-colors cursor-pointer shrink-0"
              >
                <X strokeWidth={1.75} className="h-4 w-4" />
              </button>
            </div>

            {/* Rule Type Segmented Switch */}
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#EFF1F4] rounded-lg">
              <button
                type="button"
                disabled={Boolean(editingRuleId)}
                onClick={() => setRuleType('auto_boost')}
                className={`min-h-[40px] rounded-md text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed ${
                  ruleType === 'auto_boost'
                    ? 'bg-white text-[#635BFF] shadow-2xs'
                    : 'text-[#425466] hover:text-[#0A2540] disabled:opacity-50'
                }`}
              >
                Auto-Boost ดันโพสต์ปัง
              </button>
              <button
                type="button"
                disabled={Boolean(editingRuleId)}
                onClick={() => setRuleType('stop_loss')}
                className={`min-h-[40px] rounded-md text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed ${
                  ruleType === 'stop_loss'
                    ? 'bg-white text-[#BE123C] shadow-2xs'
                    : 'text-[#425466] hover:text-[#0A2540] disabled:opacity-50'
                }`}
              >
                Stop-Loss หยุดแอดแพง
              </button>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="rule-name" className="block text-xs font-medium text-[#425466]">
                ชื่อกฎ
              </label>
              <Input
                id="rule-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={
                  ruleType === 'auto_boost'
                    ? 'เช่น ดันโพสต์ไลก์เกิน 80 อัตโนมัติ'
                    : 'เช่น หยุดแอดถ้าแชทแพงเกิน 75 บาท'
                }
                className="min-h-[42px]"
              />
            </div>

            {ruleType === 'auto_boost' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="ab-metric" className="block text-xs font-medium text-[#425466]">
                    ตัวชี้วัดโพสต์
                  </label>
                  <select
                    id="ab-metric"
                    value={abMetric}
                    onChange={(e) =>
                      setAbMetric(e.target.value as 'likes' | 'comments' | 'total_engagement')
                    }
                    className={stripeSelectClass}
                  >
                    <option value="total_engagement">การมีส่วนร่วมรวม</option>
                    <option value="likes">ยอดถูกใจ (Likes)</option>
                    <option value="comments">ยอดคอมเมนต์</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="ab-threshold" className="block text-xs font-medium text-[#425466]">
                    ถึงเกณฑ์ (ครั้ง)
                  </label>
                  <Input
                    id="ab-threshold"
                    type="number"
                    min={1}
                    value={abThreshold}
                    onChange={(e) => setAbThreshold(Number(e.target.value))}
                    className="min-h-[42px] font-sans tabular-nums"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="ab-lookback" className="block text-xs font-medium text-[#425466]">
                    ภายในกี่ชั่วโมงหลังโพสต์
                  </label>
                  <Input
                    id="ab-lookback"
                    type="number"
                    min={1}
                    max={168}
                    value={abLookback}
                    onChange={(e) => setAbLookback(Number(e.target.value))}
                    className="min-h-[42px] font-sans tabular-nums"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="ab-preset" className="block text-xs font-medium text-[#425466]">
                    เป้าหมายโฆษณา
                  </label>
                  <select
                    id="ab-preset"
                    value={abPreset}
                    onChange={(e) => setAbPreset(e.target.value as AdPresetKey)}
                    className={stripeSelectClass}
                  >
                    <option value="messages">เน้นทักแชท</option>
                    <option value="engagement">เน้นมีส่วนร่วม</option>
                    <option value="local_awareness">ยิงคนใกล้ร้าน</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="ab-budget" className="block text-xs font-medium text-[#425466]">
                    งบต่อวัน (฿ ขั้นต่ำ 50)
                  </label>
                  <Input
                    id="ab-budget"
                    type="number"
                    min={50}
                    step={50}
                    value={abBudget}
                    onChange={(e) => setAbBudget(Number(e.target.value))}
                    className="min-h-[42px] font-sans tabular-nums"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="ab-days" className="block text-xs font-medium text-[#425466]">
                    จำนวนวัน (1-30)
                  </label>
                  <Input
                    id="ab-days"
                    type="number"
                    min={1}
                    max={30}
                    value={abDays}
                    onChange={(e) => setAbDays(Number(e.target.value))}
                    className="min-h-[42px] font-sans tabular-nums"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="sl-metric" className="block text-xs font-medium text-[#425466]">
                    ตัวชี้วัดที่ตรวจสอบ
                  </label>
                  <select
                    id="sl-metric"
                    value={slMetric}
                    onChange={(e) =>
                      setSlMetric(e.target.value as 'cost_per_message' | 'cpc' | 'spend')
                    }
                    className={stripeSelectClass}
                  >
                    <option value="cost_per_message">ต้นทุนต่อแชท</option>
                    <option value="cpc">ต้นทุนต่อคลิก (CPC)</option>
                    <option value="spend">ยอดใช้จ่ายรายวัน</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="sl-operator" className="block text-xs font-medium text-[#425466]">
                    เงื่อนไข
                  </label>
                  <select
                    id="sl-operator"
                    value={slOperator}
                    onChange={(e) => setSlOperator(e.target.value as 'gt' | 'gte')}
                    className={stripeSelectClass}
                  >
                    <option value="gt">มากกว่า (&gt;)</option>
                    <option value="gte">มากกว่าหรือเท่ากับ (&ge;)</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="sl-threshold" className="block text-xs font-medium text-[#425466]">
                    เกณฑ์หยุดแอด (บาท)
                  </label>
                  <Input
                    id="sl-threshold"
                    type="number"
                    min={1}
                    value={slThreshold}
                    onChange={(e) => setSlThreshold(Number(e.target.value))}
                    className="min-h-[42px] font-sans tabular-nums"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="sl-min-spend" className="block text-xs font-medium text-[#425466]">
                    ใช้จ่ายขั้นต่ำก่อนหยุด (฿ &ge; 100)
                  </label>
                  <Input
                    id="sl-min-spend"
                    type="number"
                    min={100}
                    step={50}
                    value={slMinSpend}
                    onChange={(e) => setSlMinSpend(Number(e.target.value))}
                    className="min-h-[42px] font-sans tabular-nums"
                  />
                </div>
              </div>
            )}

            {/* Plain-Thai Rule Summary Preview */}
            <div className="rounded-lg border border-[#635BFF]/20 bg-[#635BFF]/[0.05] p-3.5 space-y-1">
              <p className="text-[11px] font-semibold text-[#5248E5]">สรุปกฎเป็นภาษาไทย</p>
              <p className="text-xs text-[#0A2540] leading-relaxed">
                {formatRuleSummaryTh(draftRuleInput)}
              </p>
            </div>

            {builderError && (
              <p role="alert" className="text-xs text-[#BE123C]">
                {builderError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2.5">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setBuilderOpen(false);
                  setEditingRuleId(null);
                }}
                className="min-h-[44px] sm:min-h-[40px]"
              >
                ยกเลิก
              </Button>
              <Button
                type="submit"
                variant="default"
                disabled={savingRule}
                className="min-h-[44px] sm:min-h-[40px]"
              >
                {savingRule && <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin" />}
                {editingRuleId ? 'บันทึกการแก้ไข' : 'บันทึกกฎอัตโนมัติ'}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

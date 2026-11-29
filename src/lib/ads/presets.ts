import type { AdPresetKey } from '../types';

export interface MetaOdaxPreset {
  key: AdPresetKey;
  labelTh: string;
  shortLabelTh: string;
  descriptionTh: string;
  objective: 'OUTCOME_ENGAGEMENT' | 'OUTCOME_AWARENESS';
  optimizationGoal: 'CONVERSATIONS' | 'POST_ENGAGEMENT' | 'REACH';
  destinationType?: 'MESSENGER';
  billingEvent: 'IMPRESSIONS';
  supportsGeoRadius: boolean;
  recommendedBudget: number;
}

export const META_AD_PRESETS: Record<AdPresetKey, MetaOdaxPreset> = {
  messages: {
    key: 'messages',
    labelTh: 'เน้นทักแชท (Messenger)',
    shortLabelTh: 'เน้นทักแชท',
    descriptionTh: 'ส่งโฆษณาหาลูกค้าที่มีแนวโน้มทักแชทสั่งซื้อผ่าน Messenger มากที่สุด',
    objective: 'OUTCOME_ENGAGEMENT',
    optimizationGoal: 'CONVERSATIONS',
    destinationType: 'MESSENGER',
    billingEvent: 'IMPRESSIONS',
    supportsGeoRadius: false,
    recommendedBudget: 300,
  },
  engagement: {
    key: 'engagement',
    labelTh: 'เน้นการมีส่วนร่วม (Engagement)',
    shortLabelTh: 'เน้นมีส่วนร่วม',
    descriptionTh: 'เพิ่มยอดกดไลก์ คอมเมนต์ และแชร์ ให้โพสต์ขายสินค้าดูน่าเชื่อถือ',
    objective: 'OUTCOME_ENGAGEMENT',
    optimizationGoal: 'POST_ENGAGEMENT',
    billingEvent: 'IMPRESSIONS',
    supportsGeoRadius: false,
    recommendedBudget: 200,
  },
  local_awareness: {
    key: 'local_awareness',
    labelTh: 'ยิงคนใกล้ร้าน (Local Awareness)',
    shortLabelTh: 'ยิงคนใกล้ร้าน',
    descriptionTh: 'เข้าถึงผู้คนในรัศมีรอบพิกัดร้านค้า เหมาะกับร้านอาหาร คาเฟ่ และหน้าร้าน',
    objective: 'OUTCOME_AWARENESS',
    optimizationGoal: 'REACH',
    billingEvent: 'IMPRESSIONS',
    supportsGeoRadius: true,
    recommendedBudget: 250,
  },
};

export function getAdPreset(key: AdPresetKey): MetaOdaxPreset {
  return META_AD_PRESETS[key];
}

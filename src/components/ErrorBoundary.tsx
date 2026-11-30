import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from './ui/button';
import { Card } from './ui/card';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  isFirestorePermissionError: boolean;
  errorMessage: string;
}

function parseFriendlyError(raw: string): { isPermission: boolean; message: string } {
  const lower = raw.toLowerCase();
  if (lower.includes('missing or insufficient permissions') || lower.includes('permission-denied')) {
    return {
      isPermission: true,
      message:
        'ไม่สามารถเชื่อมต่อฐานข้อมูล Cloud Firestore ได้ในขณะนี้ (มักเกิดจากการเปิดบังคับ Firebase App Check บนบริการ Cloud Firestore โดยยังไม่ได้ลงทะเบียน reCAPTCHA Site Key หรือสิทธิ์บัญชีไม่ครบ) กรุณาตรวจสอบที่ Firebase Console → App Check → APIs → Cloud Firestore แล้วกดโหลดหน้าใหม่อีกครั้ง',
    };
  }
  return {
    isPermission: false,
    message: 'เกิดข้อผิดพลาดชั่วคราวในการโหลดพื้นที่ทำงาน กรุณากดโหลดหน้าใหม่อีกครั้ง',
  };
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, isFirestorePermissionError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    const parsed = parseFriendlyError(error.message || '');
    return {
      hasError: true,
      isFirestorePermissionError: parsed.isPermission,
      errorMessage: parsed.message,
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('PostDiao ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh bg-[#F7F8FA] stripe-auth-aura flex items-center justify-center p-4 sm:p-6">
          <Card className="max-w-md w-full p-6 sm:p-7 text-center space-y-5">
            <div className="mx-auto h-12 w-12 rounded-xl bg-[#FEF2F2] border border-[#FECDD3] text-[#BE123C] flex items-center justify-center">
              <AlertTriangle strokeWidth={1.75} className="h-6 w-6" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-lg font-semibold tracking-[-0.01em] text-[#0F172A]">
                {this.state.isFirestorePermissionError
                  ? 'ไม่สามารถเข้าถึงฐานข้อมูล Firestore ได้'
                  : 'ขออภัย ระบบพบข้อผิดพลาดชั่วคราว'}
              </h1>
              <p className="text-sm text-[#334155] leading-relaxed">{this.state.errorMessage}</p>
            </div>
            <Button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full sm:w-auto px-5"
            >
              <RefreshCw strokeWidth={1.75} className="h-4 w-4" />
              โหลดหน้าใหม่
            </Button>
          </Card>
        </div>
      );
    }
    return this.props.children;
  }
}

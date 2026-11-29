import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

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
        <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] rounded-2xl p-6 text-center space-y-5">
            <div className="mx-auto h-12 w-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center">
              <AlertTriangle strokeWidth={1.75} className="h-6 w-6" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-lg font-semibold text-slate-900">
                {this.state.isFirestorePermissionError
                  ? 'ไม่สามารถเข้าถึงฐานข้อมูล Firestore ได้'
                  : 'ขออภัย ระบบพบข้อผิดพลาดชั่วคราว'}
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">{this.state.errorMessage}</p>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-xl text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <RefreshCw strokeWidth={1.75} className="h-4 w-4" />
              โหลดหน้าใหม่
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

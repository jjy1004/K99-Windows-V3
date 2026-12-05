import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from '@/components/ui/toast';
import { useToast } from '@/hooks/use-toast';
import { koreanSystemMessage } from '@/lib/korean-system-message';

export function Toaster() {
  const { toasts } = useToast();

  return (
    <ToastProvider>
      {toasts.map(function ({ id, title, description, action, ...props }) {
        return (
          <Toast key={id} {...props}>
            <div className="grid gap-1">
              {title && <ToastTitle>{props.variant === 'destructive' && typeof title === 'string' ? koreanSystemMessage(title, '처리 중 문제가 발생했습니다') : title}</ToastTitle>}
              {description && (
                <ToastDescription>{props.variant === 'destructive' && typeof description === 'string' ? koreanSystemMessage(description) : description}</ToastDescription>
              )}
            </div>
            {action}
            <ToastClose />
          </Toast>
        );
      })}
      <ToastViewport />
    </ToastProvider>
  );
}

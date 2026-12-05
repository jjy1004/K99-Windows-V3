import { Link } from "wouter";

export default function NotFound() {
  return (
    <div className="sector p-12 text-center max-w-md mx-auto mt-10" style={{ ["--sec" as string]: "var(--brass)" }}>
      <p className="num text-[13px] text-muted-foreground">404</p>
      <h1 className="text-[18px] font-semibold mt-1">없는 화면입니다</h1>
      <p className="text-[12.5px] text-muted-foreground mt-1">주소를 확인하거나 접수 화면으로 돌아가세요.</p>
      <Link href="/" className="chip inline-flex items-center mt-4" data-testid="link-back-home">접수 화면으로</Link>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/art";
import "./globals.css";

export const metadata: Metadata = { title: "코드 법정 | Code Court", description: "코드와 명세를 증거로, 검사의 심문에 맞서는 픽셀 법정 게임" };
export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ko"><body>
    <a href="#court-main" className="skip-link">본문으로 이동</a>
    <header className="mast"><div className="wrap mast-inner">
      <div className="brand"><span className="brand-icon" aria-hidden="true"><Icon name="scale" size={30}/></span>
        <Link href="/" aria-label="코드 법정 홈">코드 법정<small>CODE COURT</small></Link></div>
      <div className="station"><span className="light" /> DISTRICT COURT <b>제1법정</b></div>
    </div></header>
    <main id="court-main" className="wrap">{children}</main>
    <footer className="wrap"><span>◆ CODE COURT · LOCAL EDITION</span><span>DISTRICT 01　/　사건 기록 시스템</span></footer>
  </body></html>;
}

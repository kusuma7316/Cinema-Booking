import Link from "next/link";

export default function NotFound() {
  return (
    <main className="page theme-dark">
      <div className="container" style={{ maxWidth: 560, paddingBlock: 48 }}>
        <h1>We couldn&apos;t find that page</h1>
        <p className="muted" style={{ margin: "12px 0 28px" }}>
          The performance or booking may have ended or expired, or the booking may belong to a different account. Check the link and which account you&apos;re signed in with, or start again from the listings.
        </p>
        <Link href="/productions" className="btn btn-primary">See what&apos;s on</Link>
      </div>
    </main>
  );
}

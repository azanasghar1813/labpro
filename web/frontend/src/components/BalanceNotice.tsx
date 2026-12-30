export function BalanceNotice({ balance }: { balance?: number }) {
  if (!balance || balance <= 0) return null;
  return (
    <small role="status" className="no-print" style={{ display: "block", margin: "6px 0", color: "inherit", opacity: 0.8 }}>
      Balance due Rs {Number(balance).toFixed(2)}
    </small>
  );
}

import React from "react";

export function SkeletonLine({ width = "100%", height = 14, style }) {
  return (
    <span
      className="skeleton"
      style={{ width, height, borderRadius: 8, display: "block", ...style }}
    />
  );
}

export function RestaurantGridSkeleton({ count = 6 }) {
  return (
    <div className="explore-grid">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rest-card skeleton-card">
          <div className="row-between">
            <SkeletonLine width="62%" height={18} />
            <SkeletonLine width={48} height={22} />
          </div>
          <SkeletonLine width="42%" height={13} style={{ marginTop: 8 }} />
          <SkeletonLine width="92%" height={12} style={{ marginTop: 14 }} />
          <SkeletonLine width="76%" height={12} style={{ marginTop: 6 }} />
          <div className="row-between" style={{ marginTop: 18 }}>
            <SkeletonLine width={88} height={24} />
            <SkeletonLine width={74} height={24} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function CartSkeleton() {
  return (
    <div className="stack-md">
      <SkeletonLine width="70%" height={18} />
      <SkeletonLine width="45%" height={12} />
      <div className="divider" />
      {[1, 2].map((i) => (
        <div key={i} className="row-between">
          <div style={{ flex: 1 }}>
            <SkeletonLine width="78%" height={14} />
            <SkeletonLine width="40%" height={11} style={{ marginTop: 6 }} />
          </div>
          <SkeletonLine width={68} height={28} />
        </div>
      ))}
      <div className="divider" />
      <SkeletonLine width="100%" height={40} style={{ borderRadius: 10 }} />
    </div>
  );
}

export function OrdersSkeleton({ count = 3 }) {
  return (
    <div className="stack-md">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="card skeleton-card">
          <div className="row-between">
            <SkeletonLine width="35%" height={18} />
            <SkeletonLine width={96} height={24} />
          </div>
          <SkeletonLine width="55%" height={13} style={{ marginTop: 10 }} />
          <SkeletonLine width="100%" height={34} style={{ marginTop: 16 }} />
        </div>
      ))}
    </div>
  );
}

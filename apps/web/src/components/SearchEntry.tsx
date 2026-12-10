import { lazy, Suspense } from "react";

// the question box reads words and names that nothing else on the first page needs, so it loads apart from the entry
const SearchBox = lazy(() => import("./SearchBox.tsx"));

export function SearchEntry() {
  return (
    <Suspense fallback={null}>
      <SearchBox />
    </Suspense>
  );
}

import { lazy } from "react";

export const WordInspectorPage = lazy(() =>
  import("@/features/word-inspector/components/word-inspector-page").then((module) => ({
    default: module.WordInspectorPage,
  })),
);

export const WordLibraryPage = lazy(() =>
  import("@/features/word-library/components/word-library-page").then((module) => ({
    default: module.WordLibraryPage,
  })),
);

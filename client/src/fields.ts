// Form-input attributes for the admin/blog forms, read from the
// same limits the server enforces (see server/src/actions.ts), so
// the page and the server can't disagree about a field's limits.
// This replaces the hosted build-time `actionFields` macro.
export type FieldProps = {
  name: string;
  minLength?: number;
  maxLength?: number;
  required?: boolean;
  type?: string;
  min?: number;
  max?: number;
  step?: number | "any";
};

const str = (name: string, min?: number, max?: number): FieldProps => ({
  name,
  ...(min !== undefined && min > 0
    ? { minLength: min, required: true }
    : {}),
  ...(max !== undefined ? { maxLength: max } : {}),
});

const num = (name: string, required = true): FieldProps => ({
  name,
  type: "number",
  step: 1,
  ...(required ? { required: true } : {}),
});

const bool = (name: string): FieldProps => ({ name });

export const FIELDS = {
  lookupVideo: { url: str("url", 1, 2000) },
  saveInfo: {
    videoDbId: num("videoDbId"),
    platform: str("platform"),
    sourceId: str("sourceId"),
    title: str("title"),
    uploader: str("uploader"),
    description: str("description"),
    thumbnailUrl: str("thumbnailUrl"),
    error: str("error"),
  },
  getVideo: { videoDbId: num("videoDbId", false) },
  startDownload: {
    videoDbId: num("videoDbId"),
    formatDbId: num("formatDbId"),
  },
  syncDownloads: { videoDbId: num("videoDbId") },
  deleteDownload: { id: num("id") },
  deleteVideo: { id: num("id") },
  markDownloaded: { id: num("id") },
  cleanupExpiredDownloads: {},
  getSettings: {},
  setupAdminPassword: { password: str("password", 6, 200) },
  adminLogin: { password: str("password", 1, 200) },
  updateSettings: {
    token: str("token", 1, 200),
    siteTitle: str("siteTitle", 1, 120),
    siteDescription: str("siteDescription", undefined, 500),
    homepageHeadline: str("homepageHeadline", undefined, 200),
    appButtonText: str("appButtonText", 1, 80),
    apkUrl: str("apkUrl", undefined, 1000),
    playStoreUrl: str("playStoreUrl", undefined, 1000),
    donateUrl: str("donateUrl", undefined, 1000),
    seoTitle: str("seoTitle", undefined, 200),
    seoDescription: str("seoDescription", undefined, 500),
    seoKeywords: str("seoKeywords", undefined, 1000),
    adTopEnabled: bool("adTopEnabled"),
    adTopCode: str("adTopCode", undefined, 4000),
    adMiddleEnabled: bool("adMiddleEnabled"),
    adMiddleCode: str("adMiddleCode", undefined, 4000),
    adBottomEnabled: bool("adBottomEnabled"),
    adBottomCode: str("adBottomCode", undefined, 4000),
    adDownloadEnabled: bool("adDownloadEnabled"),
    adDownloadCode: str("adDownloadCode", undefined, 4000),
    adminPath: str("adminPath", undefined, 60),
  },
  changeAdminPassword: {
    token: str("token", 1, 200),
    newPassword: str("newPassword", 6, 200),
  },
  listBlogPosts: {},
  createBlogPost: {
    token: str("token", 1, 200),
    tag: str("tag", 1, 40),
    title: str("title", 1, 200),
    body: str("body", 1, 20000),
  },
  deleteBlogPost: { token: str("token", 1, 200), postId: num("postId") },
  listBlogReplies: { postKey: str("postKey", 1, 40) },
  addBlogReply: {
    postKey: str("postKey", 1, 40),
    name: str("name", 1, 60),
    body: str("body", 1, 2000),
  },
  getExtensionPackage: {},
};

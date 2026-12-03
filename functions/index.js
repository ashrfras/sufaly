const {submitJoinApplication} = require("./src/submitJoinApplication");
const {getModelSession, loginModel, logoutModel} = require("./src/authRoutes");
const {getCurrentModel, prepareProfileImageUpload} = require("./src/modelRoutes");
const {listNotifications, markNotificationsOpened} = require("./src/notificationRoutes");
const {handlePayouts} = require("./src/payoutRoutes");
const {
  adminDownloadWebpPostMedia,
  adminDownloadOriginalPostMedia,
  adminLikePost,
  adminReportPostContent,
  adminTipPost,
  createPost,
  deletePost,
  getFeedPostMedia,
  listAdminPosts,
  listFeedPosts,
  listPosts,
  preparePostUploads
} = require("./src/postRoutes");

exports.submitJoinApplication = submitJoinApplication;
exports.loginModel = loginModel;
exports.getModelSession = getModelSession;
exports.logoutModel = logoutModel;
exports.getCurrentModel = getCurrentModel;
exports.prepareProfileImageUpload = prepareProfileImageUpload;
exports.listNotifications = listNotifications;
exports.markNotificationsOpened = markNotificationsOpened;
exports.handlePayouts = handlePayouts;
exports.preparePostUploads = preparePostUploads;
exports.listAdminPosts = listAdminPosts;
exports.listFeedPosts = listFeedPosts;
exports.listPosts = listPosts;
exports.adminDownloadOriginalPostMedia = adminDownloadOriginalPostMedia;
exports.adminDownloadWebpPostMedia = adminDownloadWebpPostMedia;
exports.adminLikePost = adminLikePost;
exports.adminReportPostContent = adminReportPostContent;
exports.adminTipPost = adminTipPost;
exports.createPost = createPost;
exports.deletePost = deletePost;
exports.getFeedPostMedia = getFeedPostMedia;

const {submitJoinApplication} = require("./src/submitJoinApplication");
const {getModelSession, loginModel, logoutModel} = require("./src/authRoutes");
const {getCurrentModel} = require("./src/modelRoutes");
const {createPost, deletePost, listPosts, preparePostUploads} = require("./src/postRoutes");

exports.submitJoinApplication = submitJoinApplication;
exports.loginModel = loginModel;
exports.getModelSession = getModelSession;
exports.logoutModel = logoutModel;
exports.getCurrentModel = getCurrentModel;
exports.preparePostUploads = preparePostUploads;
exports.listPosts = listPosts;
exports.createPost = createPost;
exports.deletePost = deletePost;

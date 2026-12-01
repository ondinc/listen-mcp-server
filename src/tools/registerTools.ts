import type { ToolDeps } from "./toolTypes.js";
import { registerMeTools } from "./meTools.js";
import { registerPodcastTools } from "./podcastTools.js";
import { registerEpisodeTools } from "./episodeTools.js";
import { registerTranscriptSegmentsTools } from "./transcriptSegmentsTools.js";
import { registerSearchTools } from "./searchTools.js";
import { registerRoomPostsTools } from "./roomPostsTools.js";
import { ToolRegistrationServer } from "./toolTypes.js";

export function registerTools(server: ToolRegistrationServer, deps: ToolDeps) {
  registerMeTools(server, deps);
  registerPodcastTools(server, deps);
  registerEpisodeTools(server, deps);
  registerTranscriptSegmentsTools(server, deps);
  registerSearchTools(server, deps);
  registerRoomPostsTools(server, deps);
}

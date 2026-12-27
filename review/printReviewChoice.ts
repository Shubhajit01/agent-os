import { chooseReview } from "./chooseReview.ts"
import {
  pullRequestPathOf,
  readChangedFiles,
  readPullRequestNumberArgument,
} from "./readPullRequest.ts"

const pullRequestNumber = readPullRequestNumberArgument("choose-review")
console.log(chooseReview(await readChangedFiles(pullRequestPathOf(pullRequestNumber))))

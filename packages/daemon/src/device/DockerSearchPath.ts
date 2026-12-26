/**
 * `searchPath`, then the folders where Docker Desktop for Mac keeps `docker` and the helper that
 * `docker pull` starts for sign-in. A daemon that runs since before the install of Docker Desktop
 * does not have them on its own PATH.
 */
export const searchPathWithDockerDesktop = (
  searchPath: string,
  userHome: string | undefined,
): string =>
  [
    searchPath,
    ...(userHome === undefined ? [] : [`${userHome}/.docker/bin`]),
    "/Applications/Docker.app/Contents/Resources/bin",
  ].join(":")

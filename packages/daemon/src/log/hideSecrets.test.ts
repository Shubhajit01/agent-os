import { describe, expect, test } from "bun:test"
import { hideSecrets } from "./hideSecrets.ts"

const SECRET = "f00dfeedf00dfeedf00dfeedf00dfeed"

describe("hideSecrets", () => {
  for (const text of [
    `fatal: cannot read https://agent-os:${SECRET}@forge.test/app.git`,
    `Authorization: Bearer ${SECRET}`,
    `Authorization: token ${SECRET}`,
    `{"token":"${SECRET}"}`,
    `GITEA_TOKEN=${SECRET} docker run`,
    `api_key: '${SECRET}'`,
    `http://127.0.0.1:1/#code=${SECRET}`,
    `ghp_${SECRET}`,
    `key sk-ant-${SECRET}`,
    `eyJhbGciOiJIUzI1NiJ9.${SECRET}.${SECRET}`,
    `-----BEGIN PRIVATE KEY-----\n${SECRET}\n-----END PRIVATE KEY-----`,
  ]) {
    test(`hides the secret in: ${text.replaceAll(SECRET, "…").split("\n")[0]}`, () => {
      const shown = hideSecrets(text)
      expect(shown).not.toContain(SECRET)
      expect(shown).toContain("[hidden]")
    })
  }

  test("keeps what helps to find a problem", () => {
    for (const text of [
      "ForgeUnreachable: http://127.0.0.1:3330 did not answer",
      'Task "Add login" (tsk_01JGQ5000000000000000000R1) failed',
      "The forge refuses the token",
      "commit 3f786850e387550fdab836ed7e6dc881de23001b",
      "git@github.com:me/app.git",
    ]) {
      expect(hideSecrets(text)).toBe(text)
    }
  })
})

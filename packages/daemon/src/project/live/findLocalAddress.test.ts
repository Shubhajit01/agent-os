import { expect, test } from "bun:test"
import { findLocalAddress } from "./findLocalAddress.ts"

const ESCAPE = String.fromCharCode(27)

test.each([
  [
    `  Local:   ${ESCAPE}[36mhttp://localhost:${ESCAPE}[1m5173${ESCAPE}[22m/${ESCAPE}[39m\n`,
    "http://localhost:5173/",
  ],
  ["Listening on http://0.0.0.0:8000.\n", "http://localhost:8000"],
  ["(see https://127.0.0.1:3000/app)\n", "https://127.0.0.1:3000/app"],
  ["http://[::1]:4000\n", "http://[::1]:4000"],
  ["docs at https://localhost.example.com and https://vite.dev\n", undefined],
  ["no line end yet: http://localhost:51", undefined],
])("findLocalAddress of %j", (output, address) => {
  expect(findLocalAddress(output)).toBe(address as string)
})

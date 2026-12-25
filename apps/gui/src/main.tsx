import { render } from "@solidjs/web"
import { App } from "./App.tsx"
import "./styles.css"

const appRoot = document.getElementById("app")
if (appRoot !== null) render(() => <App />, appRoot)

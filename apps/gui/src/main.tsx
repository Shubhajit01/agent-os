import { render } from "@solidjs/web"
import { App } from "./app/app.tsx"
import "./styles/app.css"

const appRoot = document.getElementById("app")
if (appRoot !== null) render(() => <App />, appRoot)

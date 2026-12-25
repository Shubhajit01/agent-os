import { render } from "@solidjs/web"
import "@/styles/app.css"
import { Gallery } from "./gallery.tsx"

const root = document.getElementById("gallery")
if (root) render(() => <Gallery />, root)

import { message } from "antd"

window.toast = (msg, type) => {
    message[type](msg)
}

window.apiURL = import.meta.env.VITE_API_URL 
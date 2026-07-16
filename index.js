const { ethers } = require("ethers");
const express = require("express");
const TelegramBot = require("node-telegram-bot-api");
const app = express();

// --- CONFIGURACIÓN DE SEGURIDAD ---
const PROXY_ADDRESS = "0xB4047FD588b8477491A571Bd2522DDE5BE10FD7f";
const RPC_WS_URL = "wss://ethereum-sepolia-rpc.publicnode.com";

const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const CHAT_ID = process.env.CHAT_ID;
const THIRDWEB_SECRET_KEY = process.env.THIRDWEB_SECRET_KEY;

// LA SERVER WALLET QUE FONDEASTE EN THIRDWEB
const SERVER_WALLET_ADDRESS = "0x65E17C4BFdFA3f18bae1c8504e41D6dDF648e5d5";

// Agregamos la función al ABI para que Ethers sepa cómo traducirla
const ABI = [
    "event NuevoMensajeAvisado(address indexed remitente, string mensaje)",
    "function dejarMensaje(string)" 
];

let provider;
let contratoCarbonero;
let heartbeatInterval;

// 1. INICIALIZAR EL BOT DE TELEGRAM
const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });

// --- LÓGICA DE ESCRITURA (API DIRECTA + ETHERS) ---
bot.onText(/\/gritar (.+)/, async (msg, match) => {
    const chatId = msg.chat.id;
    const mensajeDelUsuario = match[1];

    try {
        bot.sendMessage(chatId, "⏳ Conectando con el mural y preparando la transacción gratis...");

        // MAGIA DE ETHERS: Traducimos el texto a la "Data" hexadecimal que pide Thirdweb
        const iface = new ethers.utils.Interface(ABI);
        const encodedData = iface.encodeFunctionData("dejarMensaje", [mensajeDelUsuario]);

        // Llamamos a la API de Thirdweb pasándole exactamente lo que pide (to y data)
        const response = await fetch("https://api.thirdweb.com/v1/transactions", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "x-secret-key": THIRDWEB_SECRET_KEY
            },
            body: JSON.stringify({
                chainId: "11155111", 
                from: SERVER_WALLET_ADDRESS,
                transactions: [
                    {
                        to: PROXY_ADDRESS,
                        data: encodedData
                    }
                ]
            })
        });

        const data = await response.json();
        console.log("Respuesta de Thirdweb API:", data);

        if (data.result && data.result.queueId) {
            bot.sendMessage(chatId, `🎉 ¡Tu mensaje fue puesto en cola y se está grabando gratis en la blockchain!\nEn unos segundos aparecerá mágicamente en el mural.`);
        } else {
            throw new Error(JSON.stringify(data));
        }

    } catch (error) {
        console.error("Error al usar la API de Thirdweb:", error);
        bot.sendMessage(chatId, "❌ Hubo un error al intentar grabar el mensaje. Asegurate de que la Wallet del Servidor tenga saldo.");
    }
});

// --- LÓGICA DE LECTURA (ETHERS V5) ---
async function iniciarLector() {
    if (!TELEGRAM_TOKEN || !CHAT_ID) {
        console.error("❌ ERROR CRÍTICO: Falta configurar TELEGRAM_TOKEN o CHAT_ID.");
        return;
    }

    if (heartbeatInterval) clearInterval(heartbeatInterval);

    try {
        console.log("🔌 Conectando a la blockchain por WebSocket...");
        provider = new ethers.providers.WebSocketProvider(RPC_WS_URL);
        contratoCarbonero = new ethers.Contract(PROXY_ADDRESS, ABI, provider);

        contratoCarbonero.on("NuevoMensajeAvisado", async (remitente, mensaje) => {
            console.log(`\n¡Llegó un mensaje! De: ${remitente} | Texto: ${mensaje}`);
            const textoTelegram = `💛🖤 ¡NUEVO MENSAJE CARBONERO!\n\nDe: ${remitente}\nMensaje: ${mensaje}`;
            bot.sendMessage(CHAT_ID, textoTelegram);
        });

        console.log("🎧 Escuchando nuevos mensajes en el Mural Carbonero...");

        heartbeatInterval = setInterval(async () => {
            try {
                if (provider) {
                    await provider.getBlockNumber();
                    console.log("💓 Latido: Conexión con la blockchain activa.");
                }
            } catch (err) {
                console.log("💔 Latido fallido. Reconectando...");
                reconnect();
            }
        }, 90000);

        if (provider._websocket) {
            provider._websocket.on("close", () => reconnect());
            provider._websocket.on("error", () => reconnect());
        }

    } catch (e) {
        console.error("❌ Error al inicializar el WebSocket:", e);
        reconnect();
    }
}

function reconnect() {
    if (heartbeatInterval) clearInterval(heartbeatInterval);
    if (provider) {
        try { provider.destroy(); } catch(e) {}
    }
    setTimeout(iniciarLector, 5000);
}

// --- SERVIDOR FANTASMA PARA RENDER ---
const PORT = process.env.PORT || 3000;
app.get("/", (req, res) => {
    res.send("Bot Carbonero escuchando y escribiendo en la blockchain 24/7 💛🖤");
});

app.listen(PORT, () => {
    console.log(`Servidor fantasma encendido en el puerto ${PORT}`);
    iniciarLector(); 
});

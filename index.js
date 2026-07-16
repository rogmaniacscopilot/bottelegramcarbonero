const { ethers } = require("ethers");
const express = require("express");
const { ThirdwebSDK } = require("@thirdweb-dev/sdk");
const TelegramBot = require("node-telegram-bot-api");
const app = express();

// --- CONFIGURACIÓN DE SEGURIDAD ---
const PROXY_ADDRESS = "0xB4047FD588b8477491A571Bd2522DDE5BE10FD7f";
const RPC_WS_URL = "wss://ethereum-sepolia-rpc.publicnode.com";

const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const CHAT_ID = process.env.CHAT_ID;
const THIRDWEB_CLIENT_ID = process.env.THIRDWEB_CLIENT_ID;
const THIRDWEB_SECRET_KEY = process.env.THIRDWEB_SECRET_KEY;

const ABI = [
    "event NuevoMensajeAvisado(address indexed remitente, string mensaje)"
];

let provider;
let contratoCarbonero;
let heartbeatInterval;

// 1. INICIALIZAR EL BOT DE TELEGRAM PARA RECIBIR COMANDOS
const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });

// 2. INICIALIZAR THIRDWEB PARA PAGAR EL GAS
const sdk = ThirdwebSDK.fromPrivateKey(
    THIRDWEB_SECRET_KEY,
    "sepolia",
    { clientId: THIRDWEB_CLIENT_ID }
);

// --- LÓGICA DE ESCRITURA (THIRDWEB) ---
bot.onText(/\/gritar (.+)/, async (msg, match) => {
    const chatId = msg.chat.id;
    const mensajeDelUsuario = match[1];

    try {
        bot.sendMessage(chatId, "⏳ Conectando con el mural y preparando la transacción gratis...");
        
        // Obtenemos el contrato a través de Thirdweb
        const contract = await sdk.getContract(PROXY_ADDRESS);
        
        // Ejecutamos la función (Asegurate de que "dejarMensaje" sea el nombre correcto en tu contrato Solidity)
        const tx = await contract.call("dejarMensaje", [mensajeDelUsuario]);
        
        const hash = tx.receipt.transactionHash;
        bot.sendMessage(chatId, `🎉 ¡Mensaje grabado en la blockchain gratis!\n🔗 Transacción: https://sepolia.etherscan.io/tx/${hash}`);
    } catch (error) {
        console.error("Error en Thirdweb:", error);
        bot.sendMessage(chatId, "❌ Hubo un error al intentar grabar el mensaje. Revisa el saldo del Server Wallet.");
    }
});

// --- LÓGICA DE LECTURA (TU CÓDIGO ORIGINAL) ---
async function iniciarLector() {
    if (!TELEGRAM_TOKEN || !CHAT_ID) {
        console.error("❌ ERROR CRÍTICO: Falta configurar TELEGRAM_TOKEN o CHAT_ID.");
        return;
    }

    if (heartbeatInterval) clearInterval(heartbeatInterval);

    try {
        console.log("🔌 Conectando a la blockchain por WebSocket...");
        provider = new ethers.WebSocketProvider(RPC_WS_URL);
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

        if (provider.websocket) {
            provider.websocket.addEventListener("close", () => reconnect());
            provider.websocket.addEventListener("error", () => reconnect());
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

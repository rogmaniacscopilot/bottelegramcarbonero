const { ethers } = require("ethers");
const express = require("express");
const app = express();

// --- CONFIGURACIÓN DE SEGURIDAD ---
const PROXY_ADDRESS = "0xB4047FD588b8477491A571Bd2522DDE5BE10FD7f";
const RPC_WS_URL = "wss://ethereum-sepolia-rpc.publicnode.com";

const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const CHAT_ID = process.env.CHAT_ID;

const ABI = [
    "event NuevoMensajeAvisado(address indexed remitente, string mensaje)"
];

let provider;
let contratoCarbonero;
let heartbeatInterval;

async function iniciarBot() {
    if (!TELEGRAM_TOKEN || !CHAT_ID) {
        console.error("❌ ERROR CRÍTICO: Falta configurar TELEGRAM_TOKEN o CHAT_ID en Render.");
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
            const url = `https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage?chat_id=${CHAT_ID}&text=${encodeURIComponent(textoTelegram)}`;

            try {
                await fetch(url);
                console.log("✅ ¡Aviso enviado con éxito a tu Telegram!");
            } catch (error) {
                console.error("❌ Falló el envío:", error);
            }
        });

        console.log("🎧 Escuchando nuevos mensajes en el Mural Carbonero...");

        // --- EL LATIDO DE CORAZÓN OPTIMIZADO (90 SEGUNDOS) ---
        // Espaciamos a 1 minuto y medio. Súper liviano para el nodo y 100% seguro contra caídas.
        heartbeatInterval = setInterval(async () => {
            try {
                if (provider) {
                    await provider.getBlockNumber();
                    console.log("💓 Latido: Conexión con la blockchain activa.");
                }
            } catch (err) {
                console.log("💔 Latido fallido. La conexión se quedó sorda. Reconectando...");
                reconnect();
            }
        }, 90000); // 90000 ms = 90 segundos

        // Monitoreo seguro de cierre de socket (con encadenamiento estrecho por si no está listo)
        if (provider.websocket) {
            provider.websocket.addEventListener("close", () => {
                console.log("🔌 El socket se cerró de forma remota. Intentando reconectar...");
                reconnect();
            });

            provider.websocket.addEventListener("error", (e) => {
                console.error("⚠️ Error detectado en el socket:", e);
                reconnect();
            });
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
    console.log("🔄 Intentando reconectar en 5 segundos...");
    setTimeout(iniciarBot, 5000);
}

// --- SERVIDOR FANTASMA PARA RENDER ---
const PORT = process.env.PORT || 3000;
app.get("/", (req, res) => {
    res.send("Bot Carbonero escuchando la blockchain 24/7 💛🖤");
});

app.listen(PORT, () => {
    console.log(`Servidor fantasma encendido en el puerto ${PORT}`);
    iniciarBot(); 
});

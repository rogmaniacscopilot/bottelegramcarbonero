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

async function iniciarBot() {
    if (!TELEGRAM_TOKEN || !CHAT_ID) {
        console.error("❌ ERROR CRÍTICO: Falta configurar TELEGRAM_TOKEN o CHAT_ID en Render.");
        return;
    }

    try {
        // Inicializamos el WebSocketProvider de v6
        const provider = new ethers.WebSocketProvider(RPC_WS_URL);
        const contratoCarbonero = new ethers.Contract(PROXY_ADDRESS, ABI, provider);

        console.log("🎧 Escuchando nuevos mensajes en el Mural Carbonero (Vía WebSockets)...");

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

        // Forma segura en v6 de escuchar errores en el proveedor WebSocket sin romper la app
        provider.on("error", (error) => {
            console.error("⚠️ Error en el proveedor WebSocket:", error);
        });

    } catch (e) {
        console.error("❌ Error al conectar el WebSocket:", e);
        console.log("🔄 Reintentando conexión en 5 segundos...");
        setTimeout(iniciarBot, 5000);
    }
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

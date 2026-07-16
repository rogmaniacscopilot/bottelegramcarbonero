const { ethers } = require("ethers");
const express = require("express");
const TelegramBot = require("node-telegram-bot-api");
const app = express();

// --- CONFIGURACIÓN DE SEGURIDAD ---
const PROXY_ADDRESS = "0xB4047FD588b8477491A571Bd2522DDE5BE10FD7f";
const RPC_WS_URL = "wss://ethereum-sepolia-rpc.publicnode.com";

const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const CHAT_ID = process.env.CHAT_ID; // Tu ID personal (Moderador)
const THIRDWEB_SECRET_KEY = process.env.THIRDWEB_SECRET_KEY;

// LA SERVER WALLET QUE FONDEASTE EN THIRDWEB
const SERVER_WALLET_ADDRESS = "0x65E17C4BFdFA3f18bae1c8504e41D6dDF648e5d5";

const ABI = [
    "event NuevoMensajeAvisado(address indexed remitente, string mensaje)",
    "function dejarMensaje(string)" 
];

let provider;
let contratoCarbonero;
let heartbeatInterval;

// Almacén temporal en memoria para los mensajes que esperan aprobación
const mensajesPendientes = new Map();

// 1. INICIALIZAR EL BOT DE TELEGRAM
const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });

// --- LÓGICA DE REFECCIÓN DE COMANDO (HINCHA) ---
bot.onText(/\/gritar (.+)/, async (msg, match) => {
    const originalChatId = msg.chat.id;
    const mensajeDelUsuario = match[1];
    const remitenteNombre = msg.from.username ? `@${msg.from.username}` : msg.from.first_name;

    // Generamos un ID único para esta solicitud de moderación
    const solicitudId = Date.now().toString();

    // Guardamos la información del mensaje temporalmente
    mensajesPendientes.set(solicitudId, {
        originalChatId: originalChatId,
        mensaje: mensajeDelUsuario,
        remitente: remitenteNombre
    });

    // 1. Avisamos al usuario que está en lista de espera
    bot.sendMessage(originalChatId, "⏳ Tu mensaje fue enviado a moderación. Esperando la aprobación del administrador... 💛🖤");

    // 2. Te enviamos la solicitud a vos en tu chat privado (CHAT_ID)
    bot.sendMessage(CHAT_ID, `🔔 **NUEVA SOLICITUD DE MODERACIÓN**\n\n👤 **De:** ${remitenteNombre}\n📝 **Mensaje:** "${mensajeDelUsuario}"\n\n¿Aprobás que se grabe en la blockchain?`, {
        parse_mode: "Markdown",
        reply_markup: {
            inline_keyboard: [
                [
                    { text: "✅ Aprobar", callback_data: `approve_${solicitudId}` },
                    { text: "❌ Rechazar", callback_data: `reject_${solicitudId}` }
                ]
            ]
        }
    });
});

// --- LÓGICA DE INTERACCIÓN CON LOS BOTONES (SÓLO PARA VOS) ---
bot.on("callback_query", async (callbackQuery) => {
    const action = callbackQuery.data; // Ej: "approve_17123123"
    const adminChatId = callbackQuery.message.chat.id;
    const messageId = callbackQuery.message.message_id;

    if (action.startsWith("approve_") || action.startsWith("reject_")) {
        const [tipoAccion, solicitudId] = action.split("_");
        const datosMensaje = mensajesPendientes.get(solicitudId);

        // Si por alguna razón el servidor se reinició y el mensaje ya no está en memoria
        if (!datosMensaje) {
            bot.answerCallbackQuery(callbackQuery.id, { text: "Error: La solicitud expiró o el bot se reinició." });
            return;
        }

        if (tipoAccion === "approve") {
            bot.answerCallbackQuery(callbackQuery.id, { text: "Procesando en la blockchain..." });
            
            // Actualizamos tu mensaje en Telegram para que sepas que se está procesando
            bot.editMessageText(`⏳ Procesando y pagando gas para: "${datosMensaje.mensaje}"...`, {
                chat_id: adminChatId,
                message_id: messageId
            });

            try {
                // Traducimos el texto a hexadecimal
                const iface = new ethers.utils.Interface(ABI);
                const encodedData = iface.encodeFunctionData("dejarMensaje", [datosMensaje.mensaje]);

                // Mandamos la transacción a Thirdweb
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

                if (data.result && data.result.transactionIds) {
                    // Modificamos tu pantalla de admin confirmando la aprobación
                    bot.editMessageText(`✅ **APROBADO Y GRABADO**\n\n👤 **De:** ${datosMensaje.remitente}\n📝 **Mensaje:** "${datosMensaje.mensaje}"\n\nLa transacción fue enviada a la blockchain gratis.`, {
                        chat_id: adminChatId,
                        message_id: messageId
                    });

                    // Le avisamos al hincha en su respectivo chat
                    bot.sendMessage(datosMensaje.originalChatId, `🎉 ¡Tu mensaje fue **aprobado** por el administrador y se está grabando gratis en el mural!\n\n📝 "${datosMensaje.mensaje}"`);
                } else {
                    throw new Error(JSON.stringify(data));
                }

            } catch (error) {
                console.error("Error al procesar con Thirdweb:", error);
                bot.editMessageText(`❌ **Fallo al enviar a blockchain**\n\nMensaje: "${datosMensaje.mensaje}"`, {
                    chat_id: adminChatId,
                    message_id: messageId
                });
                bot.sendMessage(datosMensaje.originalChatId, `❌ Lo sentimos. Hubo un error técnico al intentar grabar tu mensaje.`);
            }

        } else if (tipoAccion === "reject") {
            bot.answerCallbackQuery(callbackQuery.id, { text: "Mensaje rechazado con éxito." });

            // Modificamos tu pantalla confirmando el rechazo
            bot.editMessageText(`❌ **MENSAJE RECHAZADO**\n\n👤 **De:** ${datosMensaje.remitente}\n📝 **Mensaje:** "${datosMensaje.mensaje}"`, {
                chat_id: adminChatId,
                message_id: messageId
            });

            // Le avisamos al hincha en su chat
            bot.sendMessage(datosMensaje.originalChatId, `❌ Tu mensaje "${datosMensaje.mensaje}" fue rechazado por moderación.`);
        }

        // Limpiamos la memoria para no acumular basura
        mensajesPendientes.delete(solicitudId);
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
            // Esto envía una notificación al grupo o canal cuando ya se minó el bloque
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
    res.send("Bot Carbonero escuchando y moderando mensajes en la blockchain 24/7 💛🖤");
});

app.listen(PORT, () => {
    console.log(`Servidor fantasma encendido en el puerto ${PORT}`);
    iniciarLector(); 
});

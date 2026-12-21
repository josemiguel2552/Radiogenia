"use client";

/** Errors of the voice dictation hook, shared by the dashboard and the phone page. */

import { registerMessages } from "./i18n";

registerMessages({
  es: {
    "dictation.unavailable": "El servicio de dictado no está disponible ahora mismo. Inténtalo de nuevo en unos minutos.",
    "dictation.disabled": "El dictado por voz no está activado en tu hospital.",
    "dictation.network": "No se pudo contactar con el servicio de dictado. Comprueba tu conexión e inténtalo de nuevo.",
    "dictation.lost": "Se ha perdido la conexión con el servicio de dictado. Vuelve a pulsar el micrófono para continuar.",
    "dictation.mic_denied": "El navegador no tiene permiso para usar el micrófono. Actívalo en los ajustes del sitio y vuelve a intentarlo.",
    "dictation.mic_missing": "No se ha encontrado ningún micrófono. Conecta uno y vuelve a intentarlo.",
    "dictation.mic_busy": "Otra aplicación está usando el micrófono. Ciérrala y vuelve a intentarlo.",
    "dictation.mic_failed": "No se pudo acceder al micrófono.",
    "dictation.local_no_answer": "El motor de voz de este ordenador no respondió.",
    "dictation.local_unreachable": "No se pudo contactar con el motor de voz de este ordenador.",
    "dictation.local_garbled": "El motor de voz ha devuelto un resultado ilegible. Cierra y vuelve a abrir la aplicación; si se repite, revisa Diagnóstico.",
    "dictation.not_understood": "No se ha entendido nada. Prueba a hablar más cerca del micrófono.",
  },
  en: {
    "dictation.unavailable": "The dictation service is not available right now. Please try again in a few minutes.",
    "dictation.disabled": "Voice dictation is not enabled for your hospital.",
    "dictation.network": "Could not reach the dictation service. Check your connection and try again.",
    "dictation.lost": "The connection to the dictation service was lost. Press the microphone again to continue.",
    "dictation.mic_denied": "The browser is not allowed to use the microphone. Enable it in the site settings and try again.",
    "dictation.mic_missing": "No microphone was found. Connect one and try again.",
    "dictation.mic_busy": "Another application is using the microphone. Close it and try again.",
    "dictation.mic_failed": "Could not access the microphone.",
    "dictation.local_no_answer": "The speech engine on this computer did not respond.",
    "dictation.local_unreachable": "Could not reach the speech engine on this computer.",
    "dictation.local_garbled": "The speech engine returned an unreadable result. Close and reopen the application; if it happens again, check Diagnostics.",
    "dictation.not_understood": "Nothing was understood. Try speaking closer to the microphone.",
  },
  pt: {
    "dictation.unavailable": "O serviço de ditado não está disponível neste momento. Tente novamente em alguns minutos.",
    "dictation.disabled": "O ditado por voz não está ativado no seu hospital.",
    "dictation.network": "Não foi possível contactar o serviço de ditado. Verifique a sua conexão e tente novamente.",
    "dictation.lost": "A conexão com o serviço de ditado foi perdida. Toque novamente no microfone para continuar.",
    "dictation.mic_denied": "O navegador não tem permissão para usar o microfone. Ative-o nas configurações do site e tente novamente.",
    "dictation.mic_missing": "Nenhum microfone foi encontrado. Conecte um e tente novamente.",
    "dictation.mic_busy": "Outro aplicativo está usando o microfone. Feche-o e tente novamente.",
    "dictation.mic_failed": "Não foi possível acessar o microfone.",
    "dictation.local_no_answer": "O motor de voz deste computador não respondeu.",
    "dictation.local_unreachable": "Não foi possível contactar o motor de voz deste computador.",
    "dictation.local_garbled": "O motor de voz devolveu um resultado ilegível. Feche e abra novamente o aplicativo; se se repetir, verifique o Diagnóstico.",
    "dictation.not_understood": "Nada foi entendido. Tente falar mais perto do microfone.",
  },
});

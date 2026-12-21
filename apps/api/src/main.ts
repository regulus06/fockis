import { NestFactory } from "@nestjs/core";

import { AppModule } from "./app.module";

import { NestExpressApplication } from "@nestjs/platform-express";

import { ValidationPipe } from "@nestjs/common";

import helmet from "helmet";

import { join } from "path";

import { SubscriptionPlanService } from "./subscriptions/services/subscription-plan.service";



/* ============================================================================

   BOOTSTRAP

============================================================================ */



/* ============================================================================
   STREAM CRASH GUARD
   @google-cloud/storage can throw ERR_STREAM_UNABLE_TO_PIPE from inside its
   own response callback when a browser cancels a media download (for example
   while seeking a video). That error is not catchable on the stream and used to
   stop the whole API. Only this specific, harmless case is ignored; every
   other uncaught error still stops the process as before.
============================================================================ */

process.on("uncaughtException", (error: NodeJS.ErrnoException) => {
  if (error?.code === "ERR_STREAM_UNABLE_TO_PIPE") {
    console.warn("[GCS STREAM] A media download was cancelled by the browser; ignored.");
    return;
  }
  console.error("❌ Uncaught exception:", error);
  process.exit(1);
});

async function bootstrap() {

  const app =

    await NestFactory.create<NestExpressApplication>(
      AppModule,
      { rawBody: true },
    );



  /* ==========================================================================

     SECURITY HEADERS

  ========================================================================== */



  app.use(

    helmet({

      contentSecurityPolicy: false,

      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: {
        policy: "cross-origin",
      },

    }),

  );



  /* ==========================================================================

     TRUST PROXY

  ========================================================================== */



  app.set("trust proxy", 1);



  /* ==========================================================================

     CORS



     Local development is intentionally allowed even when the API is running

     in production on Render. This lets the local Vite frontend call the

     deployed API while you are testing.



     Production frontend origins can also be supplied through:

       FRONTEND_URL

       FRONTEND_URLS



     Examples:

       FRONTEND_URL=https://fockis.vercel.app

       FRONTEND_URLS=https://fockis.vercel.app,https://fockis.com,https://www.fockis.com

  ========================================================================== */



  const configuredFrontendOrigins: string[] = [];



  if (

    typeof process.env.FRONTEND_URL === "string" &&

    process.env.FRONTEND_URL.trim().length > 0

  ) {

    configuredFrontendOrigins.push(

      process.env.FRONTEND_URL.trim().replace(/\/+$/, ""),

    );

  }



  if (typeof process.env.FRONTEND_URLS === "string") {

    for (const origin of process.env.FRONTEND_URLS.split(",")) {

      const trimmedOrigin = origin.trim();



      if (trimmedOrigin.length > 0) {

        configuredFrontendOrigins.push(

          trimmedOrigin.replace(/\/+$/, ""),

        );

      }

    }

  }



  /*

   * These are required Fockis frontend origins.

   *

   * IMPORTANT:

   * Do not put a trailing slash on an origin.

   */

  const requiredFrontendOrigins: string[] = [

    "http://localhost:5173",

    "http://127.0.0.1:5173",

    "https://fockis.vercel.app",

    "https://fockis.com",

    "https://www.fockis.com",

  ];



  const allowedOrigins = new Set<string>();



  for (const origin of [

    ...requiredFrontendOrigins,

    ...configuredFrontendOrigins,

  ]) {

    const normalizedOrigin = origin.trim().replace(/\/+$/, "");



    if (normalizedOrigin.length > 0) {

      allowedOrigins.add(normalizedOrigin);

    }

  }



  console.log(

    "[FOCKIS CORS] Allowed origins:",

    Array.from(allowedOrigins),

  );



  app.enableCors({

    origin: (

      origin: string | undefined,

      callback: (error: Error | null, allow?: boolean) => void,

    ) => {

      /*

       * Requests without an Origin header can be legitimate:

       * - server-to-server requests

       * - health checks

       * - command-line tools

       * - internal services

       */

      if (typeof origin !== "string") {

        callback(null, true);

        return;

      }



      const normalizedOrigin = origin.trim().replace(/\/+$/, "");



      if (allowedOrigins.has(normalizedOrigin)) {

        callback(null, true);

        return;

      }



      console.warn(

        `[SECURITY] Blocked CORS origin: ${origin}`,

      );



      callback(

        new Error("CORS origin not allowed"),

        false,

      );

    },



    credentials: true,



    methods: [

      "GET",

      "HEAD",

      "POST",

      "PUT",

      "PATCH",

      "DELETE",

      "OPTIONS",

    ],



    allowedHeaders: [

      "Content-Type",

      "Accept",

      "Authorization",

      "Origin",

      "X-Requested-With",
      "Cache-Control",
      "Pragma",
      "Range",

      // Sent after a password re-check for sensitive actions (Family
      // Management, admin security tools). Without it here, browsers block
      // those requests before they reach the API.
      "X-Fockis-Reauth",

    ],



    exposedHeaders: [

      "Content-Length",

      "Content-Range",

      "Accept-Ranges",

    ],



    maxAge: 86400,

  });



  /* ==========================================================================

     GLOBAL VALIDATION

  ========================================================================== */



  app.useGlobalPipes(

    new ValidationPipe({

      whitelist: true,

      forbidNonWhitelisted: true,

      transform: true,

    }),

  );



  /* ==========================================================================

     STATIC UPLOADS



     /uploads/music/* MUST NEVER be publicly served.



     Music playback must go through:

       /music/entitlements/:contentId/playback-url



     and then:

       /music/entitlements/playback/:token

  ========================================================================== */



  const uploadsPath = join(

    process.cwd(),

    "uploads",

  );



  /* ==========================================================================

     MUSIC MEDIA SECURITY BARRIER

  ========================================================================== */



  app.use((req, res, next) => {

    /*
     * Decode the path and collapse repeated slashes the same way the static
     * file server does, so "/uploads/%6Dusic/..." or "/uploads//music/..."
     * can't slip past this check. A path that can't be decoded is refused.
     */
    let decodedPath: string;

    try {
      decodedPath = decodeURIComponent(String(req.path || ""));
    } catch {
      res.status(400).json({ statusCode: 400, message: "Invalid path." });
      return;
    }

    const requestPath = decodedPath
      .replace(/\\/g, "/")
      .replace(/\/{2,}/g, "/")
      .toLowerCase();



    if (

      requestPath === "/uploads/music" ||

      requestPath.startsWith("/uploads/music/")

    ) {

      console.warn(

        `[SECURITY] Blocked direct public music-media request: ${req.method} ${req.originalUrl}`,

      );



      res.status(403).json({

        statusCode: 403,

        message:

          "Direct music media access is not allowed. Use the authorized playback endpoint.",

        code: "DIRECT_MUSIC_MEDIA_ACCESS_BLOCKED",

      });



      return;

    }



    next();

  });



  /* ==========================================================================

     PUBLIC UPLOADS

  ========================================================================== */



  app.useStaticAssets(uploadsPath, {

    prefix: "/uploads/",



    setHeaders: (res, filePath) => {

      const lowerPath = filePath.toLowerCase();

      /* ======================================================================
         UPLOAD SAFETY
         Uploaded files are user content served from the app's own domain.
         The sandbox policy stops any script inside them (HTML, SVG) from
         running with access to fockis.com, and anything that isn't a known
         media type is downloaded instead of opened as a page.
      ====================================================================== */

      // PDFs are left out because browsers refuse to show a sandboxed PDF.
      if (!lowerPath.endsWith(".pdf")) {
        res.setHeader("Content-Security-Policy", "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'");
      }
      res.setHeader("X-Content-Type-Options", "nosniff");

      const inlineExtensions = [
        ".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif", ".pdf",
        ".mp4", ".webm", ".mov", ".mkv",
        ".mp3", ".wav", ".m4a", ".aac", ".ogg", ".oga", ".opus", ".flac",
      ];

      if (!inlineExtensions.some((extension) => lowerPath.endsWith(extension))) {
        res.setHeader("Content-Type", "application/octet-stream");
        res.setHeader("Content-Disposition", "attachment");
      }



      /* ======================================================================

         IMAGES

      ====================================================================== */



      if (

        lowerPath.endsWith(".jpg") ||

        lowerPath.endsWith(".jpeg")

      ) {

        res.setHeader("Content-Type", "image/jpeg");

      }



      if (lowerPath.endsWith(".png")) {

        res.setHeader("Content-Type", "image/png");

      }



      if (lowerPath.endsWith(".webp")) {

        res.setHeader("Content-Type", "image/webp");

      }



      if (lowerPath.endsWith(".gif")) {

        res.setHeader("Content-Type", "image/gif");

      }



      if (lowerPath.endsWith(".avif")) {

        res.setHeader("Content-Type", "image/avif");

      }



      /* ======================================================================

         PDF

      ====================================================================== */



      if (lowerPath.endsWith(".pdf")) {

        res.setHeader("Content-Type", "application/pdf");

        res.setHeader("Content-Disposition", "inline");

      }



      /* ======================================================================

         VIDEO

      ====================================================================== */



      if (lowerPath.endsWith(".mp4")) {

        res.setHeader("Content-Type", "video/mp4");

        res.setHeader("Accept-Ranges", "bytes");

        res.setHeader(

          "Cache-Control",

          "public, max-age=3600",

        );

      }



      if (lowerPath.endsWith(".webm")) {

        res.setHeader("Content-Type", "video/webm");

        res.setHeader("Accept-Ranges", "bytes");

        res.setHeader(

          "Cache-Control",

          "public, max-age=3600",

        );

      }



      if (lowerPath.endsWith(".mov")) {

        res.setHeader("Content-Type", "video/quicktime");

        res.setHeader("Accept-Ranges", "bytes");

        res.setHeader(

          "Cache-Control",

          "public, max-age=3600",

        );

      }



      if (lowerPath.endsWith(".mkv")) {

        res.setHeader("Content-Type", "video/x-matroska");

        res.setHeader("Accept-Ranges", "bytes");

        res.setHeader(

          "Cache-Control",

          "public, max-age=3600",

        );

      }



      /* ======================================================================

         AUDIO

      ====================================================================== */



      if (lowerPath.endsWith(".mp3")) {

        res.setHeader("Content-Type", "audio/mpeg");

        res.setHeader("Accept-Ranges", "bytes");

        res.setHeader(

          "Cache-Control",

          "public, max-age=3600",

        );

      }



      if (lowerPath.endsWith(".wav")) {

        res.setHeader("Content-Type", "audio/wav");

        res.setHeader("Accept-Ranges", "bytes");

        res.setHeader(

          "Cache-Control",

          "public, max-age=3600",

        );

      }



      if (lowerPath.endsWith(".m4a")) {

        res.setHeader("Content-Type", "audio/mp4");

        res.setHeader("Accept-Ranges", "bytes");

        res.setHeader(

          "Cache-Control",

          "public, max-age=3600",

        );

      }



      if (lowerPath.endsWith(".aac")) {

        res.setHeader("Content-Type", "audio/aac");

        res.setHeader("Accept-Ranges", "bytes");

        res.setHeader(

          "Cache-Control",

          "public, max-age=3600",

        );

      }



      if (lowerPath.endsWith(".ogg")) {

        res.setHeader("Content-Type", "audio/ogg");

        res.setHeader("Accept-Ranges", "bytes");

        res.setHeader(

          "Cache-Control",

          "public, max-age=3600",

        );

      }



      if (lowerPath.endsWith(".oga")) {

        res.setHeader("Content-Type", "audio/ogg");

        res.setHeader("Accept-Ranges", "bytes");

        res.setHeader(

          "Cache-Control",

          "public, max-age=3600",

        );

      }



      if (lowerPath.endsWith(".opus")) {

        res.setHeader("Content-Type", "audio/opus");

        res.setHeader("Accept-Ranges", "bytes");

        res.setHeader(

          "Cache-Control",

          "public, max-age=3600",

        );

      }



      if (lowerPath.endsWith(".flac")) {

        res.setHeader("Content-Type", "audio/flac");

        res.setHeader("Accept-Ranges", "bytes");

        res.setHeader(

          "Cache-Control",

          "public, max-age=3600",

        );

      }



      /* ======================================================================

         AD CACHE

      ====================================================================== */



      if (lowerPath.includes("/ads/")) {

        res.setHeader(

          "Cache-Control",

          "public, max-age=3600",

        );

      }

    },
  });



  /* ==========================================================================

     SUBSCRIPTION PLANS

  ========================================================================== */



  try {

    const subscriptionPlanService =

      app.get(SubscriptionPlanService);



    await subscriptionPlanService.initializeDefaults();



    console.log("✅ Subscription plans initialized.");

  } catch (error) {

    console.error(

      "❌ Failed to initialize subscription plans:",

      error,

    );

  }



  /* ==========================================================================

     PORT

  ========================================================================== */



  const configuredPort = Number(

    process.env.PORT || 3000,

  );



  const port =

    Number.isFinite(configuredPort) && configuredPort > 0

      ? configuredPort

      : 3000;



  /* ==========================================================================

     START SERVER

  ========================================================================== */



  try {

    await app.listen(port, "0.0.0.0");

  } catch (error) {

    const code =

      error &&

      typeof error === "object" &&

      "code" in error

        ? String(

            (

              error as {

                code?: unknown;

              }

            ).code,

          )

        : "";



    if (code === "EADDRINUSE") {

      console.error("");

      console.error(

        "============================================================",

      );

      console.error(

        "❌ FOCKIS API COULD NOT START",

      );

      console.error(

        "============================================================",

      );

      console.error(

        `Port ${port} is already being used.`,

      );

      console.error("");

      console.error("Run:");

      console.error(

        `netstat -ano | findstr :${port}`,

      );

      console.error("");

      console.error("Then:");

      console.error("taskkill /PID <PID> /F");

      console.error("");

      console.error(

        "============================================================",

      );

      console.error("");



      process.exit(1);

    }



    console.error(

      "❌ Failed to start Fockis API:",

      error,

    );



    process.exit(1);

  }



  /* ==========================================================================

     STARTUP LOGS

  ========================================================================== */



  console.log("");

  console.log(

    "============================================================",

  );

  console.log("🚀 FOCKIS API SERVER");

  console.log(

    "============================================================",

  );

  console.log(

    `🌐 Local API: http://localhost:${port}`,

  );



  if (process.env.NODE_ENV !== "production") {

    console.log(

      `📡 LAN API: http://192.168.1.112:${port}`,

    );

  }



  console.log(

    `📡 Server listening on: 0.0.0.0:${port}`,

  );



  if (process.env.NODE_ENV !== "production") {

    console.log(

      `🎵 MUSIC: http://192.168.1.112:${port}/music`,

    );

    console.log(

      `🎬 LIVE: http://192.168.1.112:${port}/live`,

    );

    console.log(

      `📁 Public Uploads: http://192.168.1.112:${port}/uploads/`,

    );

    console.log(

      `📄 Scanner: http://192.168.1.112:${port}/document-scanner`,

    );

  }



  console.log(

    "🔒 Protected Music: /uploads/music/* BLOCKED",

  );

  console.log(

    "🎧 Authorized Music Playback: /music/entitlements/...",

  );

  console.log(

    "============================================================",

  );

  console.log("");



  if (process.env.NODE_ENV !== "production") {

    console.log("📱 LAN access is enabled.");

    console.log(

      "   Use http://192.168.1.112:3000 from phones",

    );

    console.log(

      "   and other devices on the same network.",

    );

    console.log("");

  }



  console.log(

    "🔐 Music media protection is enabled.",

  );

  console.log("");

}



/* ============================================================================

   START

============================================================================ */



bootstrap().catch((error) => {

  console.error(

    "❌ Fockis API bootstrap failed:",

    error,

  );



  process.exit(1);

});





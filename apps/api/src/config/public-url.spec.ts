import { checkPublicUrl, publicAppUrl, publicLink, rebaseAppLinks, toPublicLink } from "./public-url";

const prod = (extra: Record<string, string> = {}) => ({ NODE_ENV: "production", ...extra }) as unknown as NodeJS.ProcessEnv;
const dev = (extra: Record<string, string> = {}) => ({ NODE_ENV: "development", ...extra }) as unknown as NodeJS.ProcessEnv;

describe("public application URL", () => {
  it("production uses FRONTEND_URL=https://fockis.com and removes trailing slashes", () => {
    expect(publicAppUrl(prod({ FRONTEND_URL: "https://fockis.com/" }))).toBe("https://fockis.com");
    expect(publicAppUrl(prod({ FRONTEND_URL: "https://fockis.com///" }))).toBe("https://fockis.com");
    expect(publicAppUrl(prod({ FRONTEND_URL: "  https://fockis.com/some/path  " }))).toBe("https://fockis.com");
  });

  it("uses only the first entry of a comma-separated list", () => {
    expect(publicAppUrl(prod({ FRONTEND_URL: "https://fockis.com,https://fockis.vercel.app" }))).toBe("https://fockis.com");
  });

  it.each([
    ["https://fockis.vercel.app", /deployment host/],
    ["https://fockis-git-main-elince.vercel.app", /deployment host/],
    ["https://fockis.onrender.com", /deployment host/],
    ["http://localhost:5173", /https|local/],
    ["http://fockis.com", /https/],
    ["not a url", /not a valid URL/],
  ])("production never links to %s — falls back to the official domain and reports why", (value, why) => {
    const c = checkPublicUrl(prod({ FRONTEND_URL: value }));
    expect(c.url).toBe("https://fockis.com");
    expect(c.valid).toBe(false);
    expect(c.problem).toMatch(why);
  });

  it("production with nothing configured still uses the official domain (never Vercel)", () => {
    expect(publicAppUrl(prod())).toBe("https://fockis.com");
  });

  it("PUBLIC_APP_URL overrides FRONTEND_URL (e.g. a staging domain)", () => {
    expect(publicAppUrl(prod({ PUBLIC_APP_URL: "https://staging.fockis.com", FRONTEND_URL: "https://fockis.com" }))).toBe("https://staging.fockis.com");
  });

  it("local development keeps its own URL (localhost allowed)", () => {
    expect(publicAppUrl(dev({ FRONTEND_URL: "http://localhost:5173/" }))).toBe("http://localhost:5173");
    expect(publicAppUrl(dev())).toBe("http://localhost:5173");
  });

  it("builds links keeping the path, token, passcode and query exactly", () => {
    const env = prod({ FRONTEND_URL: "https://fockis.com" });
    expect(publicLink("/meet/Tva7aR17ER9lmcYa1uhTNI-z?pwd=12%2034#x", env)).toBe("https://fockis.com/meet/Tva7aR17ER9lmcYa1uhTNI-z?pwd=12%2034#x");
    expect(publicLink("reset-password?token=a.b_c", env)).toBe("https://fockis.com/reset-password?token=a.b_c");
  });

  it("rewrites stored links of our old Vercel host only", () => {
    const env = prod({ FRONTEND_URL: "https://fockis.com" });
    expect(toPublicLink("https://fockis.vercel.app/meet/Tva7aR17ER9lmcYa1uhTNI-z", env)).toBe("https://fockis.com/meet/Tva7aR17ER9lmcYa1uhTNI-z");
    expect(toPublicLink("/meet/abc", env)).toBe("https://fockis.com/meet/abc");
    expect(toPublicLink("https://zoom.us/j/123?pwd=x", env)).toBe("https://zoom.us/j/123?pwd=x");
    expect(toPublicLink("https://fockis.onrender.com/uploads/a.png", env)).toBe("https://fockis.onrender.com/uploads/a.png");
    expect(toPublicLink("https://church.example.org/events", env)).toBe("https://church.example.org/events");
    expect(toPublicLink("", env)).toBe("");
  });

  it("LEGACY_APP_HOSTS adds more old hosts to rewrite", () => {
    const env = prod({ FRONTEND_URL: "https://fockis.com", LEGACY_APP_HOSTS: "old.fockis.net" });
    expect(toPublicLink("https://old.fockis.net/meet/x", env)).toBe("https://fockis.com/meet/x");
  });

  it("rewrites links inside email HTML without touching other sites", () => {
    const env = prod({ FRONTEND_URL: "https://fockis.com" });
    const html = '<a href="https://fockis.vercel.app/meet/a?b=1">Join</a> https://fockis.vercel.app <a href="https://stripe.com/x">x</a> <img src="https://fockis.onrender.com/uploads/y.png">';
    expect(rebaseAppLinks(html, env)).toBe('<a href="https://fockis.com/meet/a?b=1">Join</a> https://fockis.com <a href="https://stripe.com/x">x</a> <img src="https://fockis.onrender.com/uploads/y.png">');
  });
});

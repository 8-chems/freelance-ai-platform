# Integrating with `8-chems/8-chems.github.io` (`develop`)

The portfolio at `https://github.com/8-chems/8-chems.github.io/tree/develop` is a static React 18 SPA hosted on GitHub Pages (`homepage: "."`). Because `freelance-ai-platform` is a Next.js App Router application with server routes (`/api/mcp`, `/api/fetch-cv`), it should be deployed separately (e.g. Vercel or Render) and embedded or linked from the portfolio.

## Supported Integration Query Parameters

Both `/` and `/f/[slug]` accept URL parameters for seamless portfolio embedding:

| Parameter | Values | Purpose |
|---|---|---|
| `view` | `client` \| `freelancer` | Opens directly in Client view or Freelancer view (`/` only; `/f/[slug]` is always Client view) |
| `name` | URL-encoded string | Sets the freelancer display name (e.g. `Chemseddine%20Berbague`) |
| `cvUrl` | Public `https://...` JSON URL | Automatically fetches and loads your Portfolio JSON CV on mount via `/api/fetch-cv` |
| `embed` | `1` \| `true` | Hides the outer header chrome for clean iframe embedding |
| `theme` | `light` \| `dark` | Matches the portfolio's active theme |

## 1. Host `public/cv.json` in `8-chems.github.io`

Add a static `public/cv.json` file in your portfolio repo (you can generate it from the **Freelancer view → Personalize CV & skills → JSON → Copy / Export JSON** button):

```json
{
  "name": "Chemseddine Berbague",
  "headline": "Data Scientist & AI/MLOps Freelancer",
  "euBased": true,
  "dataProtectionCertificate": true,
  "availabilityHours": 30,
  "hourlyRate": 85,
  "currency": "EUR",
  "languages": ["French", "Arabic", "English"],
  "skills": [
    { "name": "Python", "level": "expert", "yearsUsed": 7 },
    { "name": "Machine Learning", "level": "expert", "yearsUsed": 6 },
    { "name": "RAG", "level": "advanced", "yearsUsed": 3 },
    { "name": "Docker", "level": "advanced", "yearsUsed": 4 }
  ],
  "projects": [
    {
      "title": "Retail Demand Forecast",
      "domain": "Retail",
      "rating": 4.8,
      "onTime": true,
      "skills": ["Prophet", "FastAPI", "Docker"]
    }
  ]
}
```

## 2. Embed in `8-chems.github.io` (`src/components/sections/`)

`next.config.ts` already allows iframe embedding from `https://8-chems.github.io` via `Content-Security-Policy: frame-ancestors`. Add a section component in your portfolio pointing to your hosted Next.js URL:

```jsx
export default function AiAssistantSection() {
  const src =
    "https://<your-hosted-app>/f/chems?embed=1&name=Chemseddine%20Berbague&cvUrl=https://8-chems.github.io/cv.json";
  return (
    <section aria-label="AI Project & Skills Assistant">
      <iframe
        src={src}
        title="Chemseddine Berbague — AI Portfolio Assistant"
        style={{ width: "100%", height: "85vh", border: "1px solid var(--border)", borderRadius: "12px" }}
      />
    </section>
  );
}
```

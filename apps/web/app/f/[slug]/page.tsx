import { getTranslations } from "next-intl/server";
import { McpPlayground } from "../../../studio/playground";

export function generateStaticParams() {
  return [{ slug: "chems" }, { slug: "demo" }];
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const t = await getTranslations("meta");
  return {
    title: t("publicTitle", { slug }),
    description: t("publicDescription", { slug }),
  };
}

// Public freelancer page (server-rendered) + service assistant. tenantId resolved from the slug on the server.
export default async function PublicPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <McpPlayground freelancerSlug={slug} />;
}

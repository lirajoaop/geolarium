import type { Metadata } from "next";
import { Suspense } from "react";
import { CONTENT, INVITE_ROUTE } from "@/content";
import type { Locale } from "@/engine/types";
import { previewImage } from "@/ui/RootDocument";
import { Shell } from "@/ui/Shell";
import { GLASS } from "@/ui/styles";
import GroupInvite from "./GroupInvite";

type Params = Promise<{ code: string }>;

export async function inviteMetadata(locale: Locale, params: Params): Promise<Metadata> {
  const { code } = await params;
  const t = CONTENT[locale];
  const title = `${t.groups.inviteSignedOutTitle} · Geolarium`;
  const description = t.groups.blurb;
  return {
    title,
    description,
    openGraph: { title, description, siteName: "Geolarium", locale: t.htmlLang.replace("-", "_"), images: [previewImage(locale)] },
    // An invite is for whoever received it, not for search engines.
    robots: { index: false },
    alternates: { languages: { "pt-BR": `${INVITE_ROUTE.pt}/${code}`, en: `${INVITE_ROUTE.en}/${code}` } },
  };
}

async function Invite({ locale, params }: { locale: Locale; params: Params }) {
  const { code } = await params;
  const t = CONTENT[locale];
  const other: Locale = locale === "pt" ? "en" : "pt";
  return (
    <Shell locale={locale} page="groups" otherHref={`${INVITE_ROUTE[other]}/${code}`}>
      <section className={`${GLASS} mx-auto mt-6 max-w-[34rem] p-5 md:p-8`}>
        <p className="font-semibold text-muted">{t.groups.inviteKicker}</p>
        <Suspense fallback={<p className="text-muted">{t.loading}</p>}>
          <GroupInvite locale={locale} param={code} />
        </Suspense>
      </section>
    </Shell>
  );
}

/** Landing page of an invite link. */
export function GroupInvitePage(props: { locale: Locale; params: Params }) {
  // The code is only known per request, so the page streams behind a boundary.
  return (
    <Suspense fallback={null}>
      <Invite {...props} />
    </Suspense>
  );
}

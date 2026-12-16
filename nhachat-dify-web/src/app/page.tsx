import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Cormorant_Garamond } from "next/font/google";
import Image from "next/image";
import { WineFilm } from "@/components/landing/WineFilm";
import { ZaloLink } from "@/components/landing/ZaloLink";
import styles from "@/components/landing/landing.module.css";

/* latin-ext holds đ, ơ and ư */
const cormorant = Cormorant_Garamond({
  subsets: ["latin", "latin-ext", "vietnamese"],
  style: ["normal", "italic"],
  variable: "--font-cormorant",
});

const bricolage = Bricolage_Grotesque({
  subsets: ["latin", "latin-ext", "vietnamese"],
  variable: "--font-bricolage",
});

export const metadata: Metadata = {
  /* share previews need full addresses; a preview site sets SITE_URL at build time */
  metadataBase: new URL(process.env.SITE_URL ?? "https://thechathouse.vn"),
  title: "Nhà Chát | Tư vấn chọn rượu vang qua Zalo",
  description: "Nhắn món ăn, tầm giá, gu vang của bạn. Nhà Chát chọn chai hợp rồi báo giá qua Zalo.",
  openGraph: {
    type: "website",
    locale: "vi_VN",
    siteName: "Nhà Chát",
    url: "/",
    images: {
      url: "/ly-vang/share.jpg",
      width: 1200,
      height: 630,
      alt: "Ly vang đỏ và chai Château du Pavillon trên bàn gỗ. Tối nay uống gì?",
    },
  },
};

/* the phone's address bar takes the colour of the page */
export const viewport: Viewport = { themeColor: "#2a1009" };

/* scene/index.ts finds the three acts by [data-act], in this order */
export default function LandingPage() {
  return (
    <main className={`${cormorant.variable} ${bricolage.variable}`}>
      <div className={styles.film} data-film>
        <WineFilm />

        <header className={styles.header}>
          <a className={styles.logo} href="#">
            <Image src="/nha-chat-logo.png" alt="" width={44} height={44} loading="eager" />
            NHÀ CHÁT
          </a>
          <ZaloLink className={styles.headerZalo}>Nhắn Zalo</ZaloLink>
        </header>

        <section className={`${styles.act} ${styles.opening}`} data-act data-on="" data-live="">
          <h1 className={styles.title}>
            <span>Tối nay</span> <span className={styles.second}>uống gì?</span>
          </h1>
          <div className={styles.lead}>
            <p className={styles.text}>
              Bạn nhắn món ăn, tầm giá, thích vang đậm hay dễ uống. Nhà Chát chọn chai hợp rồi báo giá qua Zalo.
            </p>
            <ZaloLink className={styles.button}>Nhận tư vấn ngay!</ZaloLink>
          </div>
          <a className={styles.next} href="#nem">
            Nếm thử ly này
            <svg
              viewBox="0 0 14 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M7 1v17M1.5 12.5 7 18l5.5-5.5" />
            </svg>
          </a>
        </section>

        <section className={`${styles.act} ${styles.tasting}`} data-act>
          <ul>
            <li>
              <b>Nhìn</b> <i>Đỏ ánh tím, màu của vang còn trẻ.</i>
            </li>
            <li>
              <b>Xoay</b> <i>Lắc vài vòng cho mùi lên rõ.</i>
            </li>
            <li>
              <b>Ngửi</b> <i>Nho đen, lý chua đỏ, gỗ sồi, gia vị.</i>
            </li>
          </ul>
        </section>

        <section className={`${styles.act} ${styles.closing}`} data-act>
          <h2 className={styles.title}>
            <span>Ly này hợp</span> <span>bò nướng.</span> <span>Còn bạn ăn gì?</span>
          </h2>
          <p className={styles.text}>
            Trong ly là Château du Pavillon, vang đỏ Bordeaux, 330.000đ một chai. Nhắn món bạn ăn, Nhà Chát tìm chai hợp
            với món đó.
          </p>
          <ZaloLink className={styles.button}>Nhận tư vấn ngay!</ZaloLink>
          <p className={styles.legal}>
            Giá chưa gồm 10% VAT. Dành cho người từ 18 tuổi. Đã uống rượu bia thì không lái xe. Hotline/Zalo 0988 895 348
          </p>
        </section>
      </div>

      <div className={styles.screen} />
      <div className={styles.screen} id="nem" />
      <div className={styles.screen} />
    </main>
  );
}

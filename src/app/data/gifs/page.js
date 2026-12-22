import AppHeader from "@/components/AppHeader";
import GifsClient from "./gifs-client";

export const metadata = {
  title: "Exercise GIFs | Fitness Circle",
};

export default function GifsPage() {
  return (
    <>
      <AppHeader />
      <GifsClient />
    </>
  );
}

import { redirect } from 'next/navigation';

// Keep old links working, but expose tag tests only in item details.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/m/gallery/${encodeURIComponent(id)}`);
}

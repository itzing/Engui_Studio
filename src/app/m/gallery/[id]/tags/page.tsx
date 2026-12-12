import MobileAppShell from '@/components/mobile/MobileAppShell';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileScreen from '@/components/mobile/MobileScreen';
import MobileTagPreview from '@/components/mobile/gallery/MobileTagPreview';
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MobileAppShell><MobileScreen><MobileHeader title="Test tags" backHref="/m/gallery" /><div className="flex-1 overflow-y-auto p-4 pb-24"><MobileTagPreview assetId={id} /></div></MobileScreen></MobileAppShell>;
}

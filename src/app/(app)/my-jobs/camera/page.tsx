import { getSessionContext } from "@/lib/data";
import { PageHeader } from "@/components/app/page-header";
import { CameraView } from "./camera-view";

/**
 * กล้องถ่ายรูป — opens straight into the camera. The photo stays on the phone;
 * its QR leads to the record of the shot.
 */
export default async function CameraPage() {
  await getSessionContext();
  return (
    <div>
      <PageHeader
        title="กล้องถ่ายรูป"
        subtitle="รูปมีวันเวลา พิกัด และ QR สำหรับตรวจสอบ และเก็บไว้ในมือถือเครื่องนี้"
      />
      <CameraView />
    </div>
  );
}

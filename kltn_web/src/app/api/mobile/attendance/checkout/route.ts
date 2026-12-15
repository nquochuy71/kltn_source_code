import { mobileOptions } from "@/lib/mobile-auth";
import { submitMobileAttendance } from "@/modules/timekeeping/mobile-attendance";

export async function OPTIONS() { return mobileOptions(); }
export async function POST(request: Request) { return submitMobileAttendance(request, "checkout"); }

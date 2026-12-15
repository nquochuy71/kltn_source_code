"use client";

import { useState, useEffect, useTransition, useRef, useCallback } from "react";
import { 
  X, 
  MapPin, 
  Camera, 
  CheckCircle2, 
  AlertTriangle, 
  LogOut, 
  Calendar, 
  RefreshCw,
  UserCheck
} from "lucide-react";
import { cn } from "@/lib/utils";
import { 
  getTodayTimekeepingStatus, 
  checkInAction, 
  checkOutAction, 
  getUserTimekeepingLogs 
} from "@/modules/timekeeping/actions";

import type { TimekeepingSetting, TimekeepingLog } from "@prisma/client";
import type { ResolvedWorkDate } from "@/modules/timekeeping/work-calendar";

type TimekeepingModalProps = {
  isOpen: boolean;
  onClose: () => void;
  user: {
    id: string;
    name: string;
    email: string;
    role: string;
  };
};

export function TimekeepingModal(props: TimekeepingModalProps) {
  return props.isOpen ? <TimekeepingModalContent key={props.user.id} {...props} /> : null;
}

function TimekeepingModalContent({ onClose, user }: TimekeepingModalProps) {
  const [isPending, startTransition] = useTransition();
  const [context, setContext] = useState<{
    log: TimekeepingLog | null;
    activeSetting: TimekeepingSetting | null;
    calendarDay: ResolvedWorkDate;
  } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const dataRequestRef = useRef(0);
  const cancelDataRequest = useCallback(() => { dataRequestRef.current++; }, []);
  const todayLog = context?.log ?? null;
  const activeSetting = context?.activeSetting ?? null;
  const [historyLogs, setHistoryLogs] = useState<TimekeepingLog[]>([]);

  // Time & Location states
  const [currentTime, setCurrentTime] = useState<string>("");
  const [currentDate, setCurrentDate] = useState<string>("");
  const [locationStatus, setLocationStatus] = useState<{
    lat?: number;
    lng?: number;
    name: string;
    isFlagged: boolean;
  }>({ name: "Đang lấy vị trí...", isFlagged: false });

  // Photo / Camera states
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const [note] = useState<string>("");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Digital clock effect
  useEffect(() => {
    const timer = setInterval(() => {
      const now = new Date();
      setCurrentTime(
        now.toLocaleTimeString("vi-VN", {
          timeZone: "Asia/Ho_Chi_Minh",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        })
      );
      setCurrentDate(
        now.toLocaleDateString("vi-VN", {
          timeZone: "Asia/Ho_Chi_Minh",
          weekday: "long",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        })
      );
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const fetchGpsLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setLocationStatus({ name: "Trình duyệt không hỗ trợ định vị GPS", isFlagged: true });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setLocationStatus({
          lat,
          lng,
          name: `Vị trí: ${lat}, ${lng}`,
          isFlagged: false,
        });
      },
      (err) => {
        setLocationStatus({
          name: `Không lấy được GPS: ${err.message}`,
          isFlagged: true,
        });
      }
    );
  }, []);

  const stopCamera = useCallback(() => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  // Resolve the company calendar before requesting location or showing evidence controls.
  const loadData = useCallback(async () => {
    const requestId = ++dataRequestRef.current;
    const [status, history] = await Promise.allSettled([
      getTodayTimekeepingStatus(),
      getUserTimekeepingLogs(),
    ]);
    if (requestId !== dataRequestRef.current) return;
    if (status.status === "fulfilled" && status.value.success && "calendarDay" in status.value) {
      const res = status.value;
      setContext(res);
      setLoadError(null);
      const hasOpenAttendance = Boolean(res.log?.checkInTime && !res.log.checkOutTime);
      if (res.activeSetting && (res.calendarDay.isWorkingDay || hasOpenAttendance)) fetchGpsLocation();
    } else {
      setContext(null);
      setLoadError(status.status === "fulfilled" ? status.value.error || "Không thể tải lịch chấm công. Vui lòng thử lại." : "Không thể tải lịch chấm công. Vui lòng thử lại.");
    }
    if (history.status === "fulfilled" && history.value.success) setHistoryLogs(history.value.logs || []);
  }, [fetchGpsLocation]);

  useEffect(() => {
    startTransition(async () => {
      await loadData();
    });

    return () => {
      cancelDataRequest();
      cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    };
  }, [cancelDataRequest, loadData]);

  // Camera handling
  const startCamera = async () => {
    try {
      stopCamera();
      setCameraActive(true);
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user" },
      });
      cameraStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch {
      setFeedback({
        type: "error",
        text: "Không thể truy cập camera. Vui lòng cấp quyền camera cho trình duyệt.",
      });
      setCameraActive(false);
    }
  };

  const capturePhoto = () => {
    if (!videoRef.current) return;
    const canvas = document.createElement("canvas");
    canvas.width = videoRef.current.videoWidth || 320;
    canvas.height = videoRef.current.videoHeight || 240;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
      setPhotoUrl(dataUrl);
      stopCamera();
    }
  };

  const handleClose = () => {
    cancelDataRequest();
    stopCamera();
    setPhotoUrl(null);
    setFeedback(null);
    onClose();
  };

  const handleCheckIn = () => {
    setFeedback(null);
    startTransition(async () => {
      const res = await checkInAction({
        lat: locationStatus.lat,
        lng: locationStatus.lng,
        photoUrl: photoUrl || undefined,
        locationName: locationStatus.name,
        note,
      });

      if (res.success) {
        setFeedback({ type: "success", text: "Check-in thành công! Chúc bạn một ngày làm việc hiệu quả." });
        setPhotoUrl(null);
        stopCamera();
        await loadData();
      } else {
        setFeedback({ type: "error", text: res.error || "Check-in thất bại!" });
      }
    });
  };

  const handleCheckOut = () => {
    setFeedback(null);
    startTransition(async () => {
      const res = await checkOutAction({
        lat: locationStatus.lat,
        lng: locationStatus.lng,
        photoUrl: photoUrl || undefined,
        locationName: locationStatus.name,
        note,
      });

      if (res.success) {
        setFeedback({ type: "success", text: "Đã check-out! Cảm ơn sự cống hiến của bạn hôm nay." });
        setPhotoUrl(null);
        stopCamera();
        await loadData();
      } else {
        setFeedback({ type: "error", text: res.error || "Check-out thất bại!" });
      }
    });
  };

  const isCheckedIn = !!todayLog?.checkInTime;
  const isCheckedOut = !!todayLog?.checkOutTime;
  const isDayOff = context?.calendarDay.isWorkingDay === false;
  const hasOpenAttendance = isCheckedIn && !isCheckedOut;
  const showAttendanceForm = Boolean(context && activeSetting && (!isDayOff || hasOpenAttendance));
  const dayOffName = context?.calendarDay.exception?.name || "Nghỉ theo lịch tuần";
  const selfieRequired = Boolean(activeSetting?.rolesRequireSelfie.includes(user.role));
  const selfieStep = isCheckedOut ? "chấm công" : isCheckedIn ? "check-out" : "check-in";
  const compactLocation =
    locationStatus.lat !== undefined && locationStatus.lng !== undefined
      ? `${locationStatus.lat.toFixed(4)}, ${locationStatus.lng.toFixed(4)}`
      : locationStatus.name;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-2xl bg-white dark:bg-zinc-950 rounded-lg shadow-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-100 dark:border-zinc-900 bg-zinc-50/50 dark:bg-zinc-900/50">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-500 text-white font-bold  ">
              {user.name.charAt(0)}
            </div>
            <div>
              <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-50">{user.name}</h2>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block capitalize">
                Chấm công cá nhân · {user.role}
              </span>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-600 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-all"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {!context && !loadError ? (
            <div role="status" aria-label="Đang tải lịch chấm công" className="space-y-5 motion-safe:animate-pulse">
              <div className="h-32 rounded-lg bg-zinc-100" />
              <div className="grid grid-cols-3 gap-3">
                <div className="h-16 rounded-lg bg-zinc-100" />
                <div className="h-16 rounded-lg bg-zinc-100" />
                <div className="h-16 rounded-lg bg-zinc-100" />
              </div>
              <span className="sr-only">Đang tải lịch chấm công…</span>
            </div>
          ) : loadError ? (
            <div role="alert" className="space-y-3 text-sm text-rose-700">
              <p>{loadError}</p>
              <button type="button" disabled={isPending} onClick={() => startTransition(async () => { await loadData(); })}
                className="inline-flex items-center gap-2 rounded-lg border border-zinc-200 px-3 py-2 font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-50">
                <RefreshCw className="h-4 w-4" /> Thử lại
              </button>
            </div>
          ) : (
          <>
          {isDayOff && (
            <div role="status" className="flex items-start gap-3 rounded-lg border border-brand-200 bg-brand-50 p-5">
              <Calendar className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" />
              <div className="space-y-1">
                <h3 className="text-base font-semibold text-brand-700">Hôm nay là ngày nghỉ: {dayOffName}</h3>
                <p className="text-sm text-zinc-600">
                  {hasOpenAttendance ? "Bạn đã check-in trước đó và vẫn có thể check-out để kết thúc lượt chấm công." : "Bạn không cần chấm công hôm nay."}
                </p>
              </div>
            </div>
          )}
          {!isDayOff && !activeSetting && (
            <p role="alert" className="text-sm text-zinc-600">Hệ thống chưa có cấu hình chấm công đang áp dụng.</p>
          )}
          {showAttendanceForm && (
          <>
          {/* Real-time Clock Banner */}
          <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-5 text-center text-white">
            <span className="text-xs font-semibold text-brand-400 uppercase tracking-widest block mb-1">
              {currentDate || "Đang tải ngày..."}
            </span>
            <span className="text-3xl sm:text-4xl font-extrabold tracking-tight font-mono text-white">
              {currentTime || "00:00:00"}
            </span>

            <div className="mt-3 flex items-center justify-center gap-3 text-[11px] text-zinc-400">
              <span>Mốc đi muộn: <strong className="text-zinc-200">{activeSetting?.lateThreshold || "08:30"}</strong></span>
              <span>·</span>
              <span>Giờ ra chuẩn: <strong className="text-zinc-200">{activeSetting?.standardCheckOut || "17:00"}</strong></span>
            </div>
          </div>


          {/* Current attendance status */}
          <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
            <div className="rounded-lg border border-zinc-200 bg-zinc-50/50 p-3.5 dark:border-zinc-800 dark:bg-zinc-900/30">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold uppercase text-zinc-400">Vị trí</span>
                <button
                  type="button"
                  onClick={fetchGpsLocation}
                  className="rounded p-0.5 text-zinc-400 transition-colors hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                  title="Cập nhật vị trí"
                  aria-label="Cập nhật vị trí"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex min-w-0 items-center gap-2 font-semibold text-zinc-700 dark:text-zinc-300" title={locationStatus.name}>
                <MapPin className={cn("h-4 w-4 shrink-0", locationStatus.isFlagged ? "text-amber-500" : "text-brand-500")} />
                <span className="truncate">{compactLocation}</span>
              </div>
            </div>

            <div className="p-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/30">
              <span className="text-[10px] text-zinc-400 font-semibold uppercase block mb-1">Check-in</span>
              {isCheckedIn ? (
                <div className="flex items-center gap-2 font-bold text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>
                    Lúc {todayLog.checkInTime ? new Date(todayLog.checkInTime).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) : "—"}
                    {todayLog.isLate && <span className="ml-1 text-[10px] text-amber-600">(Trễ)</span>}
                  </span>
                </div>
              ) : (
                <span className="font-semibold text-zinc-400">Chưa check-in</span>
              )}
            </div>

            <div className="p-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/30">
              <span className="text-[10px] text-zinc-400 font-semibold uppercase block mb-1">Check-out</span>
              {isCheckedOut ? (
                <div className="flex items-center gap-2 font-bold text-indigo-600 dark:text-indigo-400">
                  <UserCheck className="h-4 w-4" />
                  <span>
                    Lúc {todayLog.checkOutTime ? new Date(todayLog.checkOutTime).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) : "—"}
                    <span className="ml-1 text-[10px] text-zinc-500">({todayLog.workHours}h)</span>
                  </span>
                </div>
              ) : (
                <span className="font-semibold text-zinc-400">Chưa check-out</span>
              )}
            </div>
          </div>

          {/* Selfie Photo Section */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-zinc-700 dark:text-zinc-300">
              <Camera className="h-4 w-4 text-brand-500" />
              <span>
                Ảnh selfie {selfieStep} ({selfieRequired ? "Bắt buộc" : "Tùy chọn"})
              </span>
            </div>

            {photoUrl ? (
              <div className="relative w-full h-44 rounded-lg overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-black flex items-center justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photoUrl} alt="Selfie" className="h-full w-full object-cover" />
                <button
                  type="button"
                  onClick={() => setPhotoUrl(null)}
                  className="absolute top-2 right-2 p-1.5 bg-black/60 text-white rounded-lg text-xs hover:bg-black"
                >
                  Chụp lại
                </button>
              </div>
            ) : cameraActive ? (
              <div className="relative w-full h-44 rounded-lg overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-black flex items-center justify-center">
                <video ref={videoRef} autoPlay playsInline className="h-full w-full object-cover" />
                <button
                  type="button"
                  onClick={capturePhoto}
                  className="absolute bottom-3 px-4 py-2 bg-brand-600 text-white rounded-lg text-xs font-semibold  hover:bg-brand-700"
                >
                  📸 Bấm chụp
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={startCamera}
                  className="flex-1 py-3 px-4 rounded-lg border border-dashed border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900/50 hover:bg-zinc-100 text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center justify-center gap-2 transition-all"
                >
                  <Camera className="h-4 w-4 text-brand-500" />
                  Mở Camera
                </button>
              </div>
            )}
          </div>

          {/* Action Buttons */}
          <div className="grid grid-cols-2 gap-4 pt-2">
            <button
              type="button"
              onClick={handleCheckIn}
              disabled={isPending || isCheckedIn || (selfieRequired && !photoUrl)}
              className={cn(
                "py-3 px-4 rounded-lg font-bold text-xs flex items-center justify-center gap-2  transition-all",
                isCheckedIn || (selfieRequired && !photoUrl)
                  ? "bg-zinc-100 text-zinc-400 dark:bg-zinc-900 dark:text-zinc-600 cursor-not-allowed border border-zinc-200 dark:border-zinc-800"
                  : "bg-brand-600 hover:bg-brand-700 text-white "
              )}
            >
              <CheckCircle2 className="h-4 w-4" />
              {isCheckedIn ? "Đã Check-in" : "Check-in Vào ca"}
            </button>

            <button
              type="button"
              onClick={handleCheckOut}
              disabled={isPending || !isCheckedIn || isCheckedOut || (selfieRequired && !photoUrl)}
              className={cn(
                "py-3 px-4 rounded-lg font-bold text-xs flex items-center justify-center gap-2  transition-all",
                !isCheckedIn || isCheckedOut || (selfieRequired && !photoUrl)
                  ? "bg-zinc-100 text-zinc-400 dark:bg-zinc-900 dark:text-zinc-600 cursor-not-allowed border border-zinc-200 dark:border-zinc-800"
                  : "bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-500/20"
              )}
            >
              <LogOut className="h-4 w-4" />
              {isCheckedOut ? "Đã Check-out" : "Check-out Tan ca"}
            </button>
          </div>

          {/* Feedback messages */}
          {feedback && (
            <div
              className={cn(
                "p-3.5 rounded-lg text-xs font-semibold flex items-center gap-2.5",
                feedback.type === "success"
                  ? " text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 "
                  : " text-rose-800 dark:bg-rose-950/40 dark:text-rose-300 "
              )}
            >
              {feedback.type === "success" ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
              {feedback.text}
            </div>
          )}
          </>
          )}

          {/* User History Table */}
          <div className="pt-4 border-t border-zinc-100 dark:border-zinc-900 space-y-3">
            <h3 className="text-xs font-bold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
              <Calendar className="h-4 w-4 text-brand-500" />
              Lịch sử chấm công
            </h3>

            <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
              <table className="w-full text-left text-[11px]">
                <thead>
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-500 font-semibold">
                    <th className="py-2 px-3">Ngày</th>
                    <th className="py-2 px-3">Check-In</th>
                    <th className="py-2 px-3">Check-Out</th>
                    <th className="py-2 px-3">Số giờ làm</th>
                    <th className="py-2 px-3">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900 text-zinc-700 dark:text-zinc-300">
                  {historyLogs.length > 0 ? (
                    historyLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40">
                        <td className="py-2 px-3 font-semibold">{log.date}</td>
                        <td className="py-2 px-3 text-emerald-600 dark:text-emerald-400 font-medium">
                          {log.checkInTime ? new Date(log.checkInTime).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) : "—"}
                        </td>
                        <td className="py-2 px-3 text-indigo-600 dark:text-indigo-400 font-medium">
                          {log.checkOutTime ? new Date(log.checkOutTime).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) : "—"}
                        </td>
                        <td className="py-2 px-3 font-bold">{log.workHours || 0}h</td>
                        <td className="py-2 px-3">
                          {log.isFlaggedLocation ? (
                            <span className="px-1.5 py-0.5 rounded  text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 text-[9px] font-bold">Vị trí lạ</span>
                          ) : log.isLate ? (
                            <span className="px-1.5 py-0.5 rounded  text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 text-[9px] font-bold">Đi trễ</span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded  text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 text-[9px] font-bold">Chuẩn</span>
                          )}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="py-4 text-center text-zinc-400">
                        Chưa có dữ liệu chấm công.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
          </>
          )}
        </div>
      </div>
    </div>
  );
}

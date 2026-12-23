import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthUser, unauthorized, success, serverError, badRequest, notFound, forbidden } from "@/lib/middleware";

export async function GET(req: NextRequest) {
  try {
    const user = await getAuthUser(req);
    if (!user) return unauthorized();

    // M3: count unread rows in the database instead of counting the
    // latest 50 fetched rows, so the badge stays correct past 50.
    const [notifications, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      prisma.notification.count({
        where: { userId: user.id, read: false },
      }),
    ]);

    return success({ notifications, unreadCount });
  } catch (error) {
    return serverError();
  }
}

export async function PUT(req: NextRequest) {
  try {
    const user = await getAuthUser(req);
    if (!user) return unauthorized();

    await prisma.notification.updateMany({
      where: { userId: user.id, read: false },
      data: { read: true },
    });

    return success({ message: "All notifications marked as read" });
  } catch (error) {
    return serverError();
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getAuthUser(req);
    if (!user) return unauthorized();

    const { searchParams } = new URL(req.url);
    const notificationId = searchParams.get("id");
    if (!notificationId) return badRequest("Notification ID is required");

    const notification = await prisma.notification.findUnique({
      where: { id: notificationId },
    });
    if (!notification) return notFound("Notification not found");
    if (notification.userId !== user.id) return forbidden();

    await prisma.notification.update({
      where: { id: notificationId },
      data: { read: true },
    });

    return success({ message: "Notification marked as read" });
  } catch (error) {
    return serverError();
  }
}

"use client";

import { useEffect, useState } from "react";

import { APP_CONFIG } from "@/config/app-config";
import { auth, type CurrentUser } from "@/lib/auth";

const FALLBACK: CurrentUser = {
  id: "1",
  name: APP_CONFIG.name,
  username: "artex",
  email: "",
  avatar: "",
  role: "operator",
};

export function useCurrentUser(): CurrentUser {
  const [user, setUser] = useState<CurrentUser>(FALLBACK);

  useEffect(() => {
    const currentUser = auth.getCurrentUser();
    if (currentUser) {
      const name = currentUser.name.toUpperCase() === "ARTEX" ? APP_CONFIG.name : currentUser.name;
      setUser({ ...currentUser, name });
    }
  }, []);

  return user;
}

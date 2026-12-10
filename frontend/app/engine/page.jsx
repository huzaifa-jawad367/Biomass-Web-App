import DrawingMap from "../../components/map3D";
import { createClient } from "../../utils/supabase/server";
import { redirect } from "next/navigation";
export default async function Home({ searchParams }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    redirect('/sign-in');
  }

  return (
    <div className="flex justify-center pt-24 pb-6">
      <DrawingMap initialSurvey={(await searchParams).survey} />
    </div>
  );
}

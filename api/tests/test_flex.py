from uuid import uuid4

import pytest
from app.engine.flex import FlexRequest, adjust, allowed_catalog, progression
from app.engine.plan import ExerciseRecord, PlanExercise, ProfileInput


def test_flex_constraints() -> None:
    p = ProfileInput("strength", 3, ["bodyweight","barbell"], ["knee"])
    a = ExerciseRecord(str(uuid4()),"Bench","chest","barbell")
    b = ExerciseRecord(str(uuid4()),"Press","chest","bodyweight")
    c = ExerciseRecord(str(uuid4()),"Bad","chest","bodyweight",injury_tags=["knee"])
    options = [a,b,c]
    assert allowed_catalog(p, options)==[a,b]
    items = [PlanExercise(a,4,6,8,90)]
    req = FlexRequest(day_id=uuid4(),action="home")
    assert adjust(items,p,options,req)[0].exercise==b
    req.action="occupied"
    req.equipment="barbell"
    assert adjust(items,p,options,req)[0].exercise==b
    req.action="short"
    assert len(adjust(items*8,p,options,req))==5
    req.action="recover"
    assert not adjust(items,p,options,req)
    req.action="template"
    with pytest.raises(ValueError):
        adjust(items,p,options,req)


def test_adaptive() -> None:
    assert progression([],2,6,8,"steady") is None
    s = [[(50.,8)]*2]*2
    target = progression(s,2,6,8,"steady")
    assert target and target.kg==52.5
    target = progression(s,2,6,8,"hard")
    assert target and target.kg==45
    target = progression([[(50.,6)]*2]*3,2,6,8,"steady")
    assert target and "Plateau" in target.reason and target.reps==7
    target = progression([[(50.,8)]]*2,2,6,8,"easy")
    assert target and target.kg==50


def test_worker_input_validation() -> None:
    from datetime import date
    from app.services.reminders import push_origin
    from app.services.weekly import snapshot
    assert push_origin("https://fcm.googleapis.com/fcm/send/test")=="https://fcm.googleapis.com"
    for bad in ("http://fcm.googleapis.com/test","https://invalid.test/x","https://fcm.googleapis.com@invalid.test/y"):
        with pytest.raises(ValueError):
            push_origin(bad)
    with pytest.raises(ValueError):
        snapshot(date(2026,12,14))

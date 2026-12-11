const express = require("express");
const router = express.Router();
const axios = require("axios");
const dbPool = require("../../config/db_mysql_highbeam");

/*  Intelligent Decision Logic */
function decideBeamFromTags(tags) {

  if (!tags) {
    return { beam: "LOW", reason: "No OSM tags found" };
  }

  //  Highway logic
  if (tags.highway) {

    const majorHighways = [
      "motorway",
      "trunk",
      "primary"
    ];

    const mediumHighways = [
      "secondary",
      "tertiary"
    ];

    const cityRoads = [
      "residential",
      "service",
      "living_street"
    ];

    if (majorHighways.includes(tags.highway)) {
      return { beam: "HIGH", reason: "Major highway detected" };
    }

    if (mediumHighways.includes(tags.highway)) {
      return { beam: "LOW", reason: "Medium highway detected" };
    }

    if (cityRoads.includes(tags.highway)) {
      return { beam: "LOW", reason: "Urban road detected" };
    }
  }

  //  Forest detection
  if (
    tags.landuse === "forest" ||
    tags.natural === "wood"
  ) {
    return { beam: "HIGH", reason: "Forest area detected" };
  }

  //  Urban area detection
  if (
    tags.landuse === "residential" ||
    tags.place === "city" ||
    tags.place === "town"
  ) {
    return { beam: "LOW", reason: "Urban area detected" };
  }

  return { beam: "LOW", reason: "Default safety mode" };
}


/* POST /analyze */

router.post("/", async (req, res) => {
  try {

    const { user_id, latitude, longitude } = req.body;

    if (!user_id || !latitude || !longitude) {
      return res.status(400).json({ error: "user_id, latitude, longitude required" });
    }

    //  Check if user is logged in
const [activeSession] = await dbPool.query(
  `SELECT * FROM LoginSessions
   WHERE user_id = ?
   AND logout_time IS NULL`,
  [user_id]
);

if (activeSession.length === 0) {
  return res.status(401).json({
    error: "User not logged in. Please login first."
  });
}

    //  Manual override check
    const [activeRows] = await dbPool.query(
      `SELECT * FROM Users 
       WHERE id = ? 
       AND mode = 'MANUAL' 
       AND override_until > NOW()`,
      [user_id]
    );

    if (activeRows.length > 0) {
      return res.json({
        beam: "LOW",
        reason: "Manual override active (cooldown)"
      });
    }

    //  If manual expired → switch back to AUTO
    await dbPool.query(
      `UPDATE Users 
       SET mode = 'AUTO',
           manual_ended_at = NOW()
       WHERE id = ?
       AND mode = 'MANUAL'
       AND override_until <= NOW()`,
      [user_id]
    );

    /*  Overpass Query */
    const overpassQuery = `
      [out:json];
      (
        way(around:15,${latitude},${longitude});
      );
      out tags;
    `;

    const overpassResponse = await axios.post(
      "https://overpass-api.de/api/interpreter",
      overpassQuery,
      {
        headers: {
          "Content-Type": "text/plain"
        }
      }
    );

    const elements = overpassResponse.data.elements;

    let tags = null;

    if (elements.length > 0) {
      tags = elements[0].tags;
    }

    const decision = decideBeamFromTags(tags);

    // Save into database
    const [result] = await dbPool.query(
  `INSERT INTO Decisions 
   (user_id, latitude, longitude, location_type, beam_suggested, api_response)
   VALUES (?, ?, ?, ?, ?, ?)`,
  [
    user_id,
    latitude,
    longitude,
    tags?.name || tags?.highway || tags?.landuse || "unknown",
    decision.beam,
    decision.reason
  ]
);

   res.json({
  decision_id: result.insertId,
  place_name: tags?.name || "Unnamed road",
  road_type: tags?.highway || tags?.landuse || "unknown",
  beam: decision.beam,
  reason: decision.reason
});

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;